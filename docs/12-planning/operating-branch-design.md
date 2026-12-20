# Employees — the operating branch: working at a branch other than the one you were appointed to (P-HR-OPB)

**Status:** v3, 2026-12-20. The owner saw the sample and approved it; it is merged
([egycashcompany-ops/egycash#937](https://github.com/egycashcompany-ops/egycash/pull/937)): PR 1's scope
(§12) plus the «تغيير فرع التشغيل» action and its event (§5.1-5.2), without the event's consumer. He
answered Q1 and Q2 the same day, both as recommended. Attendance (PR 2), and leave and the crews
(PR 3) are next; stages D and E of the design review run first (§15).

- **Asked for by the owner on 2026-12-20.** He wrote «عاوزين جوه بيدج الموظفين إضافة فرع التشغيل بجانب فرع
  التعيين، لإمكانية تشغيل الموظف بفرع مختلف عن فرع تعيينه» ("on the employees page we want an operating
  branch next to the appointment branch, so an employee can work at a branch other than the one they
  were appointed to").
- **Approved by him on 2026-12-20:** the split in §1.2. He answered «موافق على التقسيم اللي فوق» ("I
  approve the split above"). He asked to see a sample before anything is merged («ووريني sample قبل
  الmerge»), and then «وريني ال تشغيل و التعيين» ("show me the operating and the appointment").
- **Answered by him on 2026-12-20:** Q1, A: «Operating branch only» ("only the operating branch sees and
  approves"); Q2, the recommended answer: «Same department there» ("the same department, at the
  operating branch"). Both were his replies to the questions in §1.3.
- **Defaults he has not confirmed:** O-3 to O-8 (§1.4).

His words are quoted from his messages in the Claude Code session of 2026-12-20. In this document «»
marks his words or Arabic interface text; each Arabic term is glossed at first use.

## 0. Terms

| Term | Meaning |
|---|---|
| **appointment branch** | «فرع التعيين». The branch the employee is employed by on paper. It is today's only branch: the top-level `branchId` and `employment.branchId` on the employee, which every writer sets to the same value. |
| **operating branch** | «فرع التشغيل». The branch where the employee works day to day. New. Until someone sets it, it is the appointment branch. |
| **seconded** | Working at an operating branch other than the appointment branch. Derived (`operatingBranchId ≠ branchId`), never stored. |
| **op(D)** | The operating branch in force on the Cairo date D (§4.2). |
| **working department** | The department a seconded person works in at the operating branch (Q2, §7.2). For everyone else, their own department. |
| **scope, reach** | A role grant gives a key at a scope: the organization, some branches, some departments or some sections (ADR-015, ADR-017). A reader **reaches** a record when the record's branch (or department, or section) falls inside the grant's scope. The repository adds that test to every query (`apps/api/src/shared/base/org-scope-match.ts`). |
| **Unit** | Where an approval request sits: `{ branchId, departmentCatalogId, departmentId }` (`apps/api/src/platform/approvals/approver-level.ts:39-44`). The approval chain is chosen by the company-wide department (`departmentCatalogId`, ADR-031); each rung is staffed by whoever holds the approving key at the level the rung names (organization, branch, department, unit). |
| **directory seam** | The read-only view of employees that modules outside HR use (`apps/api/src/platform/directory/index.ts`): fleet, IT, security, gold, Operations, ATM. |
| **CIT crews** | Cash-in-transit crews, built on the Operations crew board. |
| **status officers** | «مسؤولو المواقف»: officers who settle a group's unsettled attendance days (`apps/api/src/modules/hr/attendance/status-officers/`). |
| **decision window** | The per-branch setting `hr.attendance.decisionApprovalAfterDays`: a decision on a work day older than this goes to HR for approval instead of applying directly. |
| **frozen month** | A month payroll has closed. A recompute leaves its days as they are (`computeDay` returns `'frozen'`). |

All dates are Cairo dates (`Africa/Cairo`), as everywhere in HR.

## 1. The owner's request and the decisions

### 1.1 What the owner asked for

Today an employee has one branch. A person hired into branch A who works every day at branch B is
still scheduled, settled and crewed as A's.

### 1.2 The approved split

| Follows the **operating** branch | Stays on the **appointment** branch |
|---|---|
| Daily attendance: the day's expected hours, the cross-branch punch flag, the decision window, the daily sheet's «الفرع» ("branch") | The employee code (frozen to the hiring branch, `code-freeze.spec.ts`) |
| The status-officer groups' branch filter | Contracts and the printed «الفرع» on them |
| The crews: Operations (CIT) crew pool and save gate, the ATM crew board | Hiring papers, the employee file, the ID card |
| | Payroll and cost (payslips, cost centres, pay items, loans, adjustments, settlement) |
| | Insurance (social insurance, the medical insurance card) |

The change is a personnel action, «تغيير فرع التشغيل» ("change operating branch"), with an effective
date, like a transfer.

The figures payroll takes from attendance (lateness, overtime and absence minutes,
`apps/api/src/modules/hr/payroll/compensation/attendance-quantities.ts:77-81`) are computed from the
day, so for a seconded person they follow the operating branch's hours. Only the cost axis stays.

### 1.3 The owner's two questions (answered 2026-12-20)

**Q1 — Who sees and settles a seconded person's days and leave?** *Decided: A* («Operating branch
only»).

- **Recommended (A): the branch the day was worked at.** Every attendance row and every leave request is
  stamped with the operating branch in force on its day. The operating branch's HR and managers see
  and settle them (decisions, regularizations, the leave HR step). The appointment branch keeps the file,
  pay, contracts, papers and the leave balances, and stops seeing the seconded days and requests.
  When the secondment ends, the days already worked stay with the branch they were worked at.
- **Alternative (B): both branches see; the operating branch acts.** Each row carries two branch stamps,
  and every attendance and leave reader matches either. About nine collections and two hand-written
  queries change (`apps/api/src/modules/hr/attendance/decisions/decision.repository.ts:86`,
  `decision-export.ts:107`), the shared scope matcher changes, and a department reach leaks across the
  second stamp (§3, alternative 3). Roughly a third more work in PR 2 and PR 3, and a second rule for
  acting on top of seeing.
- What A costs: appointment-branch HR who open the employee's leave or attendance tab see only the days
  their branch owns. Payroll is unaffected, because it reads attendance and leave per person, without a
  branch.

**Q2 — Which department is a seconded person in, at the operating branch?** *Decided: the
recommended answer* («Same department there»).

- **Recommended: the same department, at the operating branch.** Departments are per-branch copies of
  one company-wide department (ADR-031). A security guard from A seconded to B works in B's «الأمن»
  ("Security"): B's security hours apply, B's head of security approves, B's security status officers
  settle the days. If B has no such department, the person is in no department there and the branch's
  own settings apply.
- **Alternative: keep the appointment department.** A's department hours apply at B, and the
  department and unit approval rungs stay with A's head, so one leave request is approved in two
  branches.

### 1.4 Defaults not yet confirmed

| # | Default | Why | A later change touches |
|---|---|---|---|
| O-3 | **A transfer (change of appointment branch), a rehire, or a roster import that moves the appointment branch ends the secondment.** The operating branch becomes the new appointment branch. To keep the person seconded, HR records «تغيير فرع التشغيل» after the transfer, with the same date. The transfer dialog warns about it. | A transfer is a new placement on paper. Carrying an old secondment across it silently is the likelier mistake. | The transfer, rehire and import writes (§5.3). |
| O-4 | **Only HR who reach the appointment branch record «تغيير فرع التشغيل»**, with the existing key `employee.manageActions`. The operating branch's HR cannot pull a person in. | The file and the actions engine belong to the appointment branch. One owner of each person's placement. | The action's scope (§5.1). |
| O-5 | **The employee's login stays on the appointment branch.** A seconded person's self-service is unaffected. A manager or HR officer who works at another branch is given that branch in their role assignment, as today. | A role assignment stores its branch when granted (`apps/api/src/platform/rbac/rbac.service.ts:958-986`). Moving the login's home branch without the assignments would split one person's scope. | Role assignments. |
| O-6 | **Every employed status can be seconded:** probation, active, on leave and suspended (`EMPLOYED_STATUSES`, `packages/contracts/src/modules/hr-employee.ts:130-135`). | A suspension does not change where a person is posted. | The create check (§5.1). |
| O-7 | **A back-dated change recomputes attendance** from its effective date, but never further back than the oldest month payroll has not frozen. Frozen days stay as they are. | The days already computed used the wrong branch. A frozen month has paid payslips. | The consumer (§5.4). |
| O-8 | **The operating branch is set back by the same action**, choosing «نفس فرع التعيين» ("same as the appointment branch"). The history keeps both moves. | One way to say one thing. | Nothing stored. |

## 2. What exists today

The survey read the code on 2026-12-20. Paths under `apps/api/src/modules/hr/` are written from there
(`employee-management/...`); every other path is written in full.

### 2.1 One branch in two fields

- **Every writer sets both fields to the same value:** hire from an offer
  (`employee-management/employees/employee.service.ts:352-403`), direct and external registration
  (`:648`, `:740`, `:811-923`), the transfer action
  (`employee-management/employee-actions/employee-action.service.ts:571-684`, both fields at
  `:628-633`), the rehire action (`:805-925`, `:884`), and the roster import
  (`apps/api/src/workforce-import/sync.ts:122-129`, written with a raw `$set` in
  `apps/api/src/workforce-import/run.ts:581-596`, with no action row).
- **Readers pick either field, with no rule.** The top-level `branchId` drives every data scope
  (`employee-management/employees/employee.repository.ts:96-117`), the directory seam, leave and the
  login's home branch. `employment.branchId` drives attendance (29 reads under `attendance/`), the
  placement names, payslips and contracts.
- **The meaning is fixed by an ADR.** ADR-017 §3 says "where they work *now* is `branchId`, and only
  that moves" (`docs/03-decisions/ADR-017-platform-identity-and-access-control.md:59-60`), and the
  transfer's apply step repeats it (`employee-action.service.ts:613-616`).
- **There is no branch history.** A transfer records the change entry `{ field: 'branchId', from, to }`
  with its effective date (`employee-action.service.ts:617-619`). A rehire writes `branchId` with no
  branch entry (`:881-887`); the roster import writes none at all. A "value at a date" helper exists for
  the department only (`shared/department-at.ts:41-73`, read by payslips): it sorts the moves by date
  and takes the last one on or before the day.

### 2.2 Who reads the branch, by the split

- **Attendance.** The expected hours come from, in order: the person's shift assignment, the hours set
  for their department (keyed by the department's per-branch copy), then the branch's default pattern
  (`attendance/day-records/expectations.ts:87-103`). The branch pattern still supplies the start time,
  break and grace minutes when a department rule applies (`:174-181`). The day row's `branchId` is
  documented as "the payroll/GL axis" (`attendance/day-records/day-record.model.ts:35`; attendance design
  D8, `docs/12-planning/attendance-module-design.md:50`), but nothing outside attendance reads the day
  rows' branch, and payroll reads none.
- **The status-officer groups** select members by branch AND department
  (`attendance/status-officers/members.ts:99-107`).
- **The crews** read the directory seam's `branchId`: the Operations crew pool
  (`apps/api/src/modules/operations/crew/crew-requirements.service.ts:291-296`, `:364`), its save gate
  (`apps/api/src/modules/operations/crew/crew.service.ts:816-830`, `:1131-1142`), the shipment captain
  card (`apps/api/src/modules/operations/shipments/shipment.service.ts:847`) and the ATM crew board
  (`apps/api/src/modules/atm/crew/crew-people.ts:82-83`, `:118`).
- **The armoury.** Handing a weapon over requires the clerk to reach the person's directory branch
  (`apps/api/src/modules/security/weapon-custody/weapon.service.ts:304-308`).
- **Leave.** A request stores a snapshot of the branch, department and section
  (`leave-management/leave-requests/leave-request.service.ts:427-429`), and readers and the HR queue
  are scoped on it (`leave-request.repository.ts:18-24`, `:124-134`). The approval Unit is rebuilt
  from the employee's live placement at every step (`unitOf`, `leave-request.service.ts:138-148`,
  called at `:359`, `:547`, `:697`, `:800`), as ADR-041 decision 4 requires
  (`docs/03-decisions/ADR-041-money-approvals-on-the-platform-engine.md:263-266`). The HR step's gate
  loads the employee under the `leave.approve` scope (`approveCoversEmployee`, `:841-844`). Balances
  and the ledger are scoped against the employee
  (`leave-management/leave-balances/leave-balance.controller.ts:31`, `:47`).

### 2.3 The personnel actions engine

- Types: `packages/contracts/src/modules/hr-employee-actions.ts:23-43`; the employment group's union at
  `:225-237`. Created through `POST /hr/employees/:id/actions/employment`
  (`employee-management/employee-actions/employee-action.routes.ts:94-100`), gated by
  `employee.manageActions` and loaded under that key's scope, which runs on `branchId`.
- An action dated after today is **scheduled**; the worker task `hr.employeeActions.applyScheduled`
  applies due actions every 10 minutes, in `(effectiveDate, seq)` order
  (`employee-action.repository.ts:102-113`; service `applyDueScheduled`,
  `employee-action.service.ts:1196-1212`). A past date is allowed and applies at once (`:179-185`).
- A scheduled action's change entries are empty until it applies (`:230`, `:315-319`).
- `ACTION_AFFECTED_FIELDS` (`action-fields.ts:30-83`) lists each type's fields. The overlap warning
  fires whenever another action sharing a field is still scheduled, at any date
  (`employee-action.service.ts:1174-1193`).
- Apply steps emit their events before `employee.save()` (`:674-683`; save at `:536`), on the
  in-process tier, which is fire-and-forget (`apps/api/src/platform/kernel/event-bus.ts`). Only
  `EmployeeActionApplied` is emitted after the save (`:336-341`). `hr.employee.transferred` has no
  subscriber.

### 2.4 On screen

- The employee's branch is shown once, as «الفرع» in the «شروط التوظيف» ("terms of employment") card
  of the «نظرة عامة» ("overview") tab
  (`apps/web/src/modules/hr/employee-management/employees/components/EmploymentView.tsx:44`).
- The employees list's branch column and filter use `employees.columns.branch`, «الموقع» ("location").
  The same key labels the roster field (`.../employees/lib/roster-fields.ts:53`) and «ملفي» ("my
  profile", `.../employees/pages/MyProfilePage.tsx:103`). The list's column order is fixed and pinned by
  `.../employees/lib/employee-columns.spec.tsx:27-29`; there is no column chooser.
- The history tab shows each action's type, status, date and reason, never its changes
  (`.../employees/components/ActionHistory.tsx:50-82`).

## 3. Alternatives considered

| # | Alternative | Why not |
|---|---|---|
| 1 | **A secondment record** with a start, a planned end and a status, beside the employee. | The owner described a branch "next to" the appointment branch, changed by an action with an effective date, like a transfer. A record with a planned end needs its own end job and a second way to end it early. The field, its dated history and the action give the same answers with the engine that already exists. A planned end can be added later as a scheduled «نفس فرع التعيين» action. |
| 2 | **Redefine `branchId` as the operating branch** and add an appointment field. | About 80 gates on the full file (loans, payslips, contracts, the ID card) scope on `branchId`, and so does the code freeze. Every one of them would move to the new field. |
| 3 | **Let readers match either branch** (Q1's alternative B). | Two stamps on every attendance and leave row; the scope matcher takes one branch field per level (ADR-017 §1, `apps/api/src/shared/base/base.repository.ts:253-279`), so the change reaches the shared matcher; and on branch-only collections a department reach is matched on the branch field (`org-scope-match.ts:164-170`), so the second stamp would hand B's department heads A's rows. |
| 4 | **Store the Unit on the leave request when it is filed.** | Reverses ADR-041 decision 4 for every request, transfers included. A live Unit built from the working placement answers the question with no ADR change (§8). |
| 5 | **A stored "seconded" flag.** | It can only disagree with the two branch fields it summarises. |

## 4. Storage and op(D)

### 4.1 Fields

- **`operatingBranchId`** (ObjectId) on the employee, top-level beside `branchId`. With no secondment it
  equals `branchId`. After every write it holds op(today) (§4.2).
- **`operatingBranchMoves`**: `[{ from, to, effectiveDate }]`, one entry per change, in the shape
  `departmentAt` already reads (`shared/department-at.ts`, `DepartmentMove`). It is the record of where
  the person worked, not an index: nothing else holds it. Entries are appended in the order they are
  written; the reader sorts them by date.
- **Index** `{ operatingBranchId: 1, status: 1 }`, beside `ix_branchId_status`.
- **Readers** in memory fall back to `branchId` when the field is missing (`operatingBranchId ??
  branchId`), which covers test fixtures inserted raw after the boot backfill. Queries filter on
  `operatingBranchId` only; production rows always carry it.

### 4.2 op(D) and the history helper

`departmentAt(moves, date, current)` is used as it is, with no change to `shared/department-at.ts`. It
sorts by business date, takes the last move on or before D, and before the first move answers the first
move's `from`. `operatingBranchOn(employee, date)` in `apps/api/src/modules/hr/shared/operating-branch.ts`
reads `operatingBranchMoves` through it; `moveOperatingBranch` writes them.

Every write that changes the history:

1. appends the move, dated the Cairo business date of its effective date (`cairoCalendarDate`: an
   action applied "now" at 01:00 Cairo is still the previous day in UTC); a back-dated one is placed by
   its date when read;
2. sets `operatingBranchId = op(today)`;
3. records the change entry `{ field: 'operatingBranchId', from, to }`.

### 4.3 Boot backfill

Idempotent, in the employee migration (`employee-management/employees/employee.migration.ts`), for
`{ operatingBranchId: { $exists: false } }`:

- the moves are rebuilt from the applied actions' `branchId` change entries, each at the Cairo date of
  its action's effective date. Before the first move, `departmentAt` answers that move's `from`, so no
  entry for the hire is needed. A person never transferred gets no moves;
- a rehire into another branch and a roster import that moved the branch left no entry. When the last
  rebuilt move ends anywhere but today's `branchId`, one closing move to `branchId` is added, dated the
  hiring date when that is after the last move (the rehire), otherwise the day of the backfill (the
  import, whose date was never recorded). Without it op(D) would answer the old branch for every day,
  today included;
- `operatingBranchId = branchId`.

**Known limit:** for a person moved by a roster import, the days between the import and the backfill
read the branch before it. The days before the backfill were computed against today's branch anyway
(§13).

## 5. The action, the other writers, and the event

### 5.1 «تغيير فرع التشغيل»

- **Type** `operatingBranchChange` in the employment group. Payload `{ operatingBranchId: objectId |
  null }`; `null` means «نفس فرع التعيين» (O-8). Effective date, reason, note and attachment come from
  the shared action shell.
- **Who:** `employee.manageActions`, loaded under that key's scope (O-4). Self-action is refused, as for
  every action.
- **Create checks:** the branch exists and is active, through a helper outside the engine file that
  answers yes or no and never returns a branch document or code (`code-freeze.spec.ts:46-55` keeps the
  engine away from branch codes); the person is employed (O-6).
- **Apply check:** if the target equals op(effectiveDate) at apply time, the action applies with no
  change and emits nothing. So a change created right after a scheduled transfer, with the same date,
  applies after it (`seq` order) and keeps the person seconded (O-3).

### 5.2 Apply

Write the history as in §4.2, `employee.save()`, then emit `hr.employee.operatingBranchChanged` `{
employeeId, from, to, effectiveDate }` on the reliable tier (outbox, BullMQ, idempotent consumers).
The event is added to the contracts event catalog (`packages/contracts/src/events/catalog.ts`).

### 5.3 Transfer, rehire and the roster import (O-3)

- **Transfer and rehire:** add the new appointment branch to the history at the effective date, record
  `{ field: 'operatingBranchId', from, to }` (and, for rehire, the missing `{ field: 'branchId', from,
  to }`), and emit the same event **after** the save. `ACTION_AFFECTED_FIELDS` lists
  `operatingBranchId` under `transfer`, `rehire` and the new type, and `branchId` under `rehire`.
- **Rehire date:** the move is dated the hiring date, but never later than today. A rehire applies at
  once even with a future hiring date and changes `branchId` then, so a later move would show the
  person as seconded until the hiring date.
- **Roster import:** the roster's «الفرع» column is the appointment branch. When a row moves `branchId`,
  `applyImportedUpdate` (`employee-management/employees/employee.import.ts`) reads the person's history,
  and when the new branch is not op(today) it pushes a move dated today (`$push`, so an action applied
  meanwhile keeps its own), sets `operatingBranchId`, and emits the event after the write. The diff in
  `apps/api/src/workforce-import/sync.ts` is unchanged: the import never reads or writes the operating
  branch itself. A row that does not move the branch leaves both untouched.
- **Hire and registration:** `operatingBranchId` defaults to `branchId` in the schema, with no history
  entry: with no moves, op(D) answers the current value.
- **The event** is emitted after the action is saved. If writing it fails, the failure is logged and the
  action stays applied.

### 5.4 The consumer, in attendance (O-7)

On `hr.employee.operatingBranchChanged`, attendance enqueues one job per event, keyed by the event id:

- **Recompute** the person's days from `max(effectiveDate, first day of the oldest unfrozen month)` to
  today, through the window path (`attendance/day-records/day-record.service.ts:1075`), in the worker.
  Frozen days are skipped; an error on one day is logged and the walk goes on; the job is retried as a
  whole, which is safe because computing a day twice gives the same row.
- **Restamp** the current items with the new operating branch: open shift assignments (the assignment
  keeps its shift; shifts carry no branch), registered phones, and the `employeeBranchId` stamp on
  attendance enrolments. An enrolment belongs to one physical device; to punch at B, the person is
  enrolled on B's device by B's device administrator, as any new arrival is.
- **Restamp** the person's pending leave requests (§8), from PR 3.

## 6. Who sees and who acts (Q1: A, decided)

### 6.1 Rows carry the branch the day was worked at

Each attendance row keeps one branch stamp, now written from op(D) for the day D it describes, or from
the current operating branch for current items. The field names do not change:

| Rows | Stamp written at |
|---|---|
| day records `branchId` | `attendance/day-records/day-record.service.ts:1022` |
| punches `employeeBranchId` | `attendance/punches/punch.service.ts:155-162`, `:309-358`; phone `attendance/mobile/mobile-punch.service.ts:765-766` |
| regularization punches `employeeBranchId`: written today as null and filled at boot from the punch's branch (`attendance/attendance.migration.ts:64-81`); written explicitly from now on | `attendance/regularizations/regularization.service.ts:433-462` |
| decisions, regularizations | `attendance/decisions/decision.service.ts:170`, `regularization.service.ts:174` |
| shift assignments, phones, punch attempts, enrolments' `employeeBranchId` | `attendance/assignments/shift-assignment.service.ts:108`, `mobile-punch.service.ts:452`, `:566`, `attendance/enrollments/attendance-enrollment.service.ts:106` |
| leave requests `branchId`, `departmentId`, `sectionId` | `leave-request.service.ts:427-429` (§8) |

The repositories and their scopes do not change: the operating branch's readers reach these rows
through their existing branch grants, and the appointment branch's readers no longer do for the seconded
days. Department-scoped readers are not narrowed on the attendance collections today
(`apps/api/src/shared/base/org-scope-match.ts:18-20`, `:151-154`); that stays as it is and is reported
in §13.

The day row's comment and attendance design D8 are corrected: the row's `branchId` is the branch the day
was worked at; payroll reads no row branch.

### 6.2 Listing people: a working-branch query at named call sites

Some attendance and leave paths list or load **people**, not rows. They query the employee repository
with the reader's branch scope matched on `operatingBranchId` instead of `branchId`, through repository
methods that name the field (`listWorkingAt`, `getWorkingById`). The shared `scopeSelector` and the
per-key rules do not change, and every other employee read stays on the appointment branch. The call
sites:

- the daily sheet's register of people (`day-record.service.ts:636`, `:646-650`, `:716-718`; the
  repository's branch filter at `employee.repository.ts:941-942`);
- the status-officer groups' members (`status-officers/members.ts:99-107`), with the department
  matched as in §7.2;
- the enrolment and shift-assignment pickers;
- the leave HR step's gate (`approveCoversEmployee`, §8).

The register is current state, as it is today after a transfer: a person whose secondment has ended
leaves B's register, while B's rows for the days they worked there stay in B's decision and
regularization queues.

### 6.3 What each branch sees

| | Operating branch (B) | Appointment branch (A) |
|---|---|---|
| The employee page and file | no | yes |
| The daily sheet, decisions, regularizations for days at B | yes | no |
| The person's attendance month (`EmployeeMonthPage`) | yes, through the period summary, which gains both branches and the job title (`day-record.service.ts:559-564`), so the page no longer needs `useEmployee` (`EmployeeMonthPage.tsx:78`) | yes, for the days at A |
| Leave requests filed while at B | yes, and acts on the HR step | no |
| Leave balances and ledger | no | yes |
| Payroll, contracts, papers | no | yes |

Filing leave on someone's behalf stays on the employee page (`EmployeeLeaveTab.tsx:87`), so only A's HR
can do it for a seconded person.

## 7. Attendance follows the operating branch

### 7.1 The rule, enforced

Every attendance read of a person's branch goes through `operatingBranchOn(employee, D)` for a day D,
or `operatingBranchId` for current items. A source spec under `attendance/` forbids
`employment.branchId` there, after the existing guards (`attendance/punch-source-guards.spec.ts`,
`enrollment-guards.spec.ts`). The 29 reads today fall into:

| Reads | Uses |
|---|---|
| The day's expected hours (`day-record.service.ts:953-956`, `day-records/day-inputs.ts:194-211`, `status-officers/unsettled.ts:238-245`); the cache key becomes per branch and date | op(D), and the working department (§7.2) |
| The cross-branch punch flag (`day-record.service.ts:990`, `day-inputs.ts:308`, `day-records/derive-day.ts:331`, `:594`) | op(D) |
| The decision window (`decisions/decision.service.ts:141-144`, `status-officers/officer.service.ts:378-380`, `:407-410`, `:435`), through one shared helper so the officers' page and the save agree | op(D) |
| Manual, imported and regularization punches | op(D) |
| The phone's pattern and punch (`mobile-punch.service.ts:265-270`, `:765-766`) | current |
| The summary roster (`day-record.service.ts:533-545`) | op(D) for each day |
| The exports: the sheet (`day-records/attendance-export.ts:100`) and per employee (`:132-161`) print both «فرع التعيين» and «فرع التشغيل» | op(D) and the appointment branch |

### 7.2 The working department (Q2, decided)

For a seconded person on day D, the working department is the operating branch's copy of their
department's company-wide entry, found with `findByCatalogIdsSystem([catalogId], [op(D)])`
(`apps/api/src/platform/organization/departments/department.repository.ts:30`), cached per catalog
entry and branch. It is derived, never stored, so a department change at A carries over. With no copy at
B, or a department created before the catalog, there is none.

It is used for the department's hours (the second step in §2.2), the status-officer groups (a group of
"B + B's Security" matches people working at B whose department is any copy of Security), and the leave
Unit (§8).

### 7.3 What a seconded person's day looks like

The shift assignment if they have one; otherwise B's Security hours if B has them; otherwise B's pattern.
B's start, break and grace fill whatever the department rule leaves out. A punch on B's device raises no
cross-branch flag.

## 8. Leave

- **The Unit stays live (ADR-041 decision 4 unchanged)** and is built from the working placement:
  `{ branchId: operatingBranchId, departmentCatalogId: the person's department's catalog entry,
  departmentId: the working department or null }`. The chain is the company-wide department's, as for
  everyone. The direct manager's step is unchanged (per person, already cross-branch,
  `leave-request.repository.ts:110-121`).
- **The snapshot** (`branchId`, `departmentId`, `sectionId`) is written from the working placement when
  the request is filed (`sectionId` null for a seconded person). The consumer restamps the person's
  **pending** requests when the operating branch changes, so the queue, the gate and the Unit agree;
  decided requests keep their stamp.
- **The HR step's gate** (`approveCoversEmployee`) loads the person with the working-branch query
  (§6.2), so B's HR acts and A's does not.
- Cancel and early return (`leave-request.service.ts:1212`, `:1253`) go through the same gate.

## 9. The crews and the armoury

- The directory seam gains `operatingBranchId` (`apps/api/src/platform/directory/index.ts:30`, mapper
  `apps/api/src/modules/hr/directory-seams.ts:62`, `:90`, projection `employee.repository.ts:73-75`).
- The Operations crew pool, member card, save gate and captain card, and the ATM crew pool and person
  facts, read `operatingBranchId ?? branchId` (the sites in §2.2). A board for a future date reads the
  current operating branch, as it reads every other placement.
- **Weapon handover** accepts a clerk who reaches either the person's appointment branch or their
  operating branch (`weapon.service.ts:304-308`), so B's armoury can arm B's crew.
- Every other directory consumer stays on the appointment branch: fleet's driver registry
  (`apps/api/src/modules/fleet/driver-profiles/driver-profile.service.ts:279`, `:341`), IT and gold.

## 10. Screens

New keys go in `apps/web/src/platform/localization/i18n.ts`, Arabic and English.

| Where | What | Keys (Arabic / English) |
|---|---|---|
| «نظرة عامة» → «شروط التوظيف» | «فرع التعيين» replaces «الفرع»; under it «فرع التشغيل», or «نفس فرع التعيين» when not seconded. The same on «ملفي». | `employees.columns.branch` «فرع التعيين» / "Appointment branch" and `employees.columns.operatingBranch` «فرع التشغيل» / "Operating branch" (one key per name, shared with the list); `employees.placement.sameAsAppointment` «نفس فرع التعيين» / "Same as the appointment branch" |
| The actions menu | «تغيير فرع التشغيل» beside «نقل» ("transfer"), for `employee.manageActions` holders while the person is employed. The dialog: the current operating branch, the new one («نفس فرع التعيين — <name>» first, then the other active branches), the reason, the effective date, the note, the attachment, the overlap warning. The rehire dialog's branch also reads «فرع التعيين». | `employees.actions.operatingBranch.title` «تغيير فرع التشغيل» / "Change operating branch" |
| The transfer dialog | The branch field reads «فرع التعيين». While seconded, when the branch is changed, it warns «سيعود فرع التشغيل إلى فرع التعيين الجديد». Its out-of-date code hint (`employees.actions.transfer.codeHint`) is not changed by this work: reported in §13. | `employees.actions.transfer.endsSecondment` / "The operating branch will return to the new appointment branch" |
| The employees list | `employees.columns.branch` becomes «فرع التعيين» (also on the roster field and «ملفي», which show the appointment branch). A new column «فرع التشغيل» joins the fixed order after it, with a filter. B's HR does not find their secondees here (the list stays on the appointment branch); they find them on the daily sheet. | `employees.columns.operatingBranch` «فرع التشغيل» / "Operating branch" |
| The daily sheet | The «الفرع» filter matches the working branch (§6.2) and reads «فرع التشغيل». | `attendance.daily.branch` relabelled |
| The attendance month pages (`EmployeeMonthPage.tsx:135`, `EmployeeAttendanceTab.tsx:112`, `MyAttendancePage.tsx:213`) | The header shows «فرع التشغيل» when seconded. | the placement keys |
| The history tab | For this action, the transfer and the rehire, a line under the action's name: «فرع التشغيل: فرع القاهرة ← فرع المعادي», with names from `useBranchNames` (closed branches included). `EmployeeActionDto` carries no payload, so a scheduled action shows the line once it applies. | `employees.history.change` «{{label}}: {{from}} ← {{to}}» / "{{label}}: {{from}} → {{to}}" |

## 11. Risks and limits

- **A lost event** leaves days computed against the old branch. The reliable tier keeps the event in
  the outbox until a consumer takes it. The outbox row is written after the employee's save, not in one
  transaction, so a crash between the two loses it; the nightly computation of the previous day
  (`hr.module.ts:2596-2604`) then corrects only that day. Re-applying the change is the manual repair.
- **The recompute window** never reaches a frozen month. A secondment back-dated into one leaves those
  days on the old branch, by design (O-7).
- **The backfill gap** (§4.3): history before a rehire or a roster move is not known.
- **Between PR 2 and PR 3**, a seconded person's attendance follows the operating branch while leave and
  crews still follow the appointment branch. PR 3 restamps pending leave requests when it deploys.
- **Visibility moves with the stamp**: A's HR stops seeing B's days of a seconded person (Q1, decided).
- **Department hours at B**: a person whose department B does not have works on B's branch pattern
  (Q2, decided).

## 12. Delivery plan

Three pull requests. Each is shown to the owner as screenshots from a local run before it is merged.

| PR | What | Behaviour after it |
|---|---|---|
| 1 | Storage (§4.1), the history helper (§4.2), the boot backfill (§4.3), hire, registration, transfer, rehire and import keeping the field and history in step, the DTOs, the employee card and «ملفي», the list column and filter, the «فرع التعيين» labels, the history tab's «من ← إلى» | Both branches are shown; they are always equal, because nothing sets the operating branch yet |
| 2 | The action (§5.1-5.2), the event and its consumer (§5.4), the stamps (§6.1), the working-branch query (§6.2), attendance (§7), the period summary, the source guard, the regularization punch fix, a new ADR-046 that amends ADR-017 §3's wording of `branchId` and records the working-branch query | The operating branch can be set; attendance follows it |
| 3 | The directory seam, the crews and the armoury (§9); leave's Unit, snapshot, gate and restamp (§8), with a one-time restamp of the pending requests of people already seconded | Leave and crews follow it |

**The sample (merged as #937).** PR 1, plus PR 2's action, its dialog and its event, so the owner
can see a seconded person. The event is emitted with no consumer yet; until the
consumer exists a secondment changes the screens only. Hire and registration get the operating branch
from the schema default (`operatingBranchId` defaults to `branchId`).

**Files, by PR.**

- PR 1: `employee.model.ts`, `employee.migration.ts`, `shared/department-at.ts`, `employee.service.ts`,
  `employee-action.service.ts` (transfer, rehire), `action-fields.ts`,
  `apps/api/src/workforce-import/sync.ts` and `run.ts`, `packages/contracts/src/modules/hr-employee.ts`
  (`EmploymentDetailsDto` `:727`, `EmployeePlacementDto` `:853`), `employee.mapper.ts`,
  `employee-placement.ts`; web `EmploymentView.tsx`, `MyProfilePage.tsx`, `employee-columns.tsx`,
  `EmployeesListPage.tsx`, `ActionHistory.tsx`, `i18n.ts`.
- PR 2: `packages/contracts/src/modules/hr-employee-actions.ts` (type, payload, union),
  `packages/contracts/src/events/catalog.ts`, `employee-action.service.ts`, `hr.module.ts` (consumer
  and job), `employee.repository.ts` (working-branch query), the attendance files in §6.1 and §7.1,
  `attendance.migration.ts`, the new ADR-046, `docs/12-planning/attendance-module-design.md` (D8 note);
  web `ActionsMenu.tsx` and the new dialog, `EmployeeMonthPage.tsx`, the daily sheet.
- PR 3: `apps/api/src/platform/directory/index.ts`, `apps/api/src/modules/hr/directory-seams.ts`, the
  crew and ATM files in §2.2, `weapon.service.ts`, `leave-request.service.ts`,
  `leave-request.repository.ts`.

**Tests.**

- Tests that pin today's behaviour and change: `apps/api/tests/integration/hr-advisor-indexes.spec.ts:245-365`
  (the sheet's branch filter moves to the new index), `status-officers/members.spec.ts:44`, `:101`,
  `employee-placement.spec.ts:43`, `employee.mapper.spec.ts:313`,
  `apps/api/src/workforce-import/sync.spec.ts:125`, `:246-248`, `employee-columns.spec.tsx:27-29`,
  `packages/contracts/src/events/catalog.spec.ts`. Integration fixtures that insert employees raw and
  then list attendance set `operatingBranchId`.
- PR 1: `operating-branch.spec.ts` (a back-dated move, a move to where they already are, a move that
  starts tomorrow, ending a secondment); the backfill from transfer entries, run twice; transfer, rehire
  and import writing the history.
- PR 2: the action now, scheduled, back-dated, refused out of scope, refused for an inactive branch, back
  to «نفس فرع التعيين», and created after a same-date scheduled transfer; the consumer's recompute window
  and restamps; a seconded day using B's department hours and B's grace, with no cross-branch flag on
  B's device; the day, decision and regularization visible to B and not to A; the source guard.
- PR 3: the crew pools and save gate; the armoury at B; leave routed to B's chain with the working
  department; B's HR passing the gate and A's not; a pending request restamped when the secondment ends.

## 13. Out of scope, reported

- The transfer dialog's description says a transfer between branches changes the code's prefix
  (`employees.actions.transfer.codeHint`); since ADR-017 the code is frozen at hire. Not changed here.
- Payroll cost at the operating branch.
- Re-homing role assignments when a person moves (O-5).
- A planned end date for a secondment (§3, alternative 1).
- Existing gaps, not caused by this design:
  - filing leave on someone's behalf loads the subject with no scope check
    (`leave-request.service.ts:316-322`, route `leave-request.routes.ts:75`);
  - department-scoped readers are not narrowed on the attendance collections (§6.1);
  - the manual punch has no check that the writer reaches the person
    (`attendance/punches/punch.controller.ts:25-28`);
  - a recompute restamps a transferred person's past days with today's branch; §4.2 fixes it for
    every transfer recorded with a change entry.

## 14. What the owner is told

In Arabic, plainly: what follows the operating branch and what stays (§1.2); Q1 with the recommended
answer and what it costs, then Q2; the defaults O-3 to O-8; that lateness, overtime and absence figures
for a seconded person follow the operating branch's hours; the three pull requests, each with
screenshots before it is merged.

## 15. Review (2026-12-20)

- **Preset:** Full, first pass, stages A to C: `egm-zoom-out`, `egm-comprehension`, `egm-design` and
  `egm-codebase-details`. Stages D and E run after the owner answers Q1 and Q2, on the doc as it then
  stands.
- **Findings:** 46 after merging (F1-F46), checked by two read-only verifiers, which also found three
  more: the armoury, ADR-017 §3's wording, and the rehire's missing branch entry.
- **Dropped:** none outright. Partly right, and fixed as corrected: F1 (v1 did reverse ADR-041 decision
  4; §8 now keeps it), F6 (the subject is loaded with no scope, §13), F9 (the transfer listener gap was
  already in v1; the new part is fixed), F14 (same-date order is `(effectiveDate, seq)`), F22 (the branch
  still supplies start, break and grace), F23 (frozen days do not stop the walk), F29 and F33.
- **Fixed in v2:** F1-F5 and F12 (one stamp per row, a live Unit, the working-branch query at named call
  sites: §6, §8), F6, F7-F8 (§4), F9-F10 (§5), F11 and F18 (PR order and the deploy restamp, §12), F13
  (the source guard, §7.1), F14 (§5.1), F15-F16 (§5.3; the flag is derived), F17 (§6.2), F19 (§1.2),
  F20 (§0), F21 (§5.4), F22 (§7.2-7.3), F23 (§5.4), F24 (§3), F25 (§11), F26 (§6.1), F27 and F30 (§12),
  F28 (§10), F29 (§4.1), F31 (§6.3), F32 (§5.1), F33-F35, F36 (v1's O-1 and O-6 are replaced by Q1 and
  Q2), F37 (§10), F38 (ADR-046, PR 2), F39 (O-6), F40 (§2.3), F41 (citation removed), F42-F46, and the
  three the verifiers added (§9, §12, §5.3).
- **Escalated to the owner:** Q1 (who sees and acts) and Q2 (the working department). He answered both
  on 2026-12-20, as recommended (§1.3).
- **Contested, accepted, declined, open:** none.
