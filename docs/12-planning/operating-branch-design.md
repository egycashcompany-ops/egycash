# Employees — the operating branch: working at a branch other than the one you were appointed to (P-HR-OPB)

**Status:** v5, 2026-12-20. The design review is complete (stages A to E, §15; the stage E re-run is
recorded in §15), pending the owner's answer to O-9, the armoury (§1.4); §9 is written on the
recommended answer. The owner saw the sample and approved it; it is merged
([egycashcompany-ops/egycash#937](https://github.com/egycashcompany-ops/egycash/pull/937)): the
storage, the history and its backfill, the «تغيير فرع التشغيل» action and its event, and the screens
(§12, "Shipped in #937"). The event has no consumer yet. He answered Q1 and Q2 the same day, both as
recommended. Attendance (PR 2), and leave, the crews and the armoury (PR 3) are next.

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
- **Asked of him, not yet answered:** O-9 (§1.4).

His words are quoted from his messages in the Claude Code session of 2026-12-20. In this document «»
marks his words or Arabic interface text; each Arabic term is glossed at first use.

## 0. Terms

| Term | Meaning |
|---|---|
| **appointment branch** | «فرع التعيين». The branch the employee is employed by on paper: the top-level `branchId` and `employment.branchId` on the employee, which every writer sets to the same value. Before #937 it was the employee's only branch. |
| **operating branch** | «فرع التشغيل». The branch where the employee works day to day: `operatingBranchId`, added by #937. Until someone sets it, it is the appointment branch. |
| **seconded** | Working at an operating branch other than the appointment branch. Derived (`operatingBranchId ≠ branchId`), never stored. |
| **op(D)** | The operating branch in force on the Cairo date D (§4.2). |
| **working department** | The department a person works in on day D (Q2, §7.2): their own department when it sits at op(D); otherwise op(D)'s copy of the same company-wide department, or none. For someone never seconded or transferred, their own department. |
| **working placement** | op(D) and the working department on D. For current items, `operatingBranchId` and today's working department. |
| **scope, reach** | A role grant gives a key at a scope: the organization, some branches, some departments or some sections (ADR-015, ADR-017). A reader **reaches** a record when the record's branch (or department, or section) falls inside the grant's scope. The repository adds that test to every query (`apps/api/src/shared/base/org-scope-match.ts`). |
| **Unit** | Where an approval request sits: `{ branchId, departmentCatalogId, departmentId }` (`apps/api/src/platform/approvals/approver-level.ts:39-44`). The approval chain is chosen by the company-wide department (`departmentCatalogId`, ADR-031); each rung is staffed by whoever holds the approving key at the level the rung names (organization, branch, department, unit). |
| **directory seam** | The read-only view of employees that modules outside HR use (`apps/api/src/platform/directory/index.ts`): fleet, IT, security, gold, Operations, ATM. |
| **CIT crews** | Cash-in-transit crews, built on the Operations crew board. |
| **status officers** | «مسؤولو المواقف»: officers who settle a group's unsettled attendance days (`apps/api/src/modules/hr/attendance/status-officers/`). |
| **decision window** | The per-branch setting `hr.attendance.decisionApprovalAfterDays`: a decision on a work day older than this goes to HR for approval instead of applying directly. |
| **frozen month** | A month payroll has closed. Its day rows carry `frozenAt`, and a recompute leaves them as they are (`computeDay` returns `'frozen'`). A row missing from a frozen month would still be inserted, which is why the consumer's window has a floor (§5.4). |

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

**Clarification, 2026-12-20 (review stage D, D10).** Q1 and Q2 above are the text the owner answered
and stay as written. For leave, "stamped with the operating branch in force on its day" is built as: a
leave request is stamped with the working placement when it is filed, and restamped while it is
pending whenever the operating branch changes (§8); a decided request keeps its stamp. Attendance rows
are stamped with op(D) for the day D they describe (§6.1).

### 1.4 Defaults not yet confirmed, and one open question

| # | Default | Why | A later change touches |
|---|---|---|---|
| O-3 | **A transfer (change of appointment branch), a rehire, or a roster import that moves the appointment branch ends the secondment.** The operating branch becomes the new appointment branch. To keep the person seconded, HR records «تغيير فرع التشغيل» after the transfer, with the same date. The transfer dialog warns about it. | A transfer is a new placement on paper. Carrying an old secondment across it silently is the likelier mistake. | The transfer, rehire and import writes (§5.3). |
| O-4 | **Only HR who reach the appointment branch record «تغيير فرع التشغيل»**, with the existing key `employee.manageActions`. The operating branch's HR cannot pull a person in. | The file and the actions engine belong to the appointment branch. One owner of each person's placement. | The action's scope (§5.1). |
| O-5 | **The employee's login stays on the appointment branch.** A seconded person's self-service is unaffected. A manager or HR officer who works at another branch is given that branch in their role assignment, as today. | A role assignment stores its branch when granted (`apps/api/src/platform/rbac/rbac.service.ts:958-986`). Moving the login's home branch without the assignments would split one person's scope. | Role assignments. |
| O-6 | **Every employed status can be seconded:** probation, active, on leave and suspended (`EMPLOYED_STATUSES`, `packages/contracts/src/modules/hr-employee.ts:130-135`). | A suspension does not change where a person is posted. | The create check (§5.1). |
| O-7 | **A back-dated change recomputes attendance** from its effective date, but never further back than the oldest month payroll has not frozen. Frozen days stay as they are. | The days already computed used the wrong branch. A frozen month has paid payslips. | The consumer (§5.4). |
| O-8 | **The operating branch is set back by the same action**, choosing «نفس فرع التعيين» ("same as the appointment branch"). The history keeps both moves. | One way to say one thing. | Nothing stored. |
| O-9 | **Asked of the owner on 2026-12-20, not yet answered: which branch's armoury hands a weapon to a seconded person?** Recommended: **the operating branch only**, as the crews. Alternative: either branch. | The crews follow the operating branch (§1.2), and Q1 A gave each day one branch that acts. An armoury at either branch is a second rule for acting, on a security control. | The weapon handover gate (§9). |

## 2. What exists today

The survey read the code on 2026-12-20, before #937 merged. Where #937 changed something, the bullet
says what is on main now. Paths under `apps/api/src/modules/hr/` are written from there
(`employee-management/...`); every other path is written in full.

### 2.1 The appointment branch in two fields, and the operating branch beside it

- **Every writer sets both appointment fields to the same value:** hire from an offer and direct and
  external registration (`employee-management/employees/employee.service.ts`: `create`,
  `registerDirect`, `registerExternal`), the transfer action
  (`employee-management/employee-actions/employee-action.service.ts`, `applyTransfer`, both fields),
  the rehire action (`applyRehire`), and the roster import (`apps/api/src/workforce-import/sync.ts:123-131`,
  written through `applyImportedUpdate` in `employee-management/employees/employee.import.ts`, called
  from `apps/api/src/workforce-import/run.ts:597`, with no action row). Since #937 each of them also
  keeps `operatingBranchId` and its history in step (§5.3); hire and registration get it from the
  schema default.
- **Readers pick either appointment field, with no rule.** The top-level `branchId` drives every data
  scope (`employee-management/employees/employee.repository.ts:98-119`), the directory seam, leave and
  the login's home branch. `employment.branchId` drives attendance (28 reads in the non-spec files
  under `attendance/`), the placement names, payslips and contracts. Nothing outside the employees
  list's filter reads `operatingBranchId` yet.
- **The meaning is fixed by an ADR.** ADR-017 §3 says "where they work *now* is `branchId`, and only
  that moves" (`docs/03-decisions/ADR-017-platform-identity-and-access-control.md:59-60`), and the
  comment in `applyTransfer` repeats it. #937 documents `operatingBranchId` as "where the employee works
  today" (`employee.model.ts:273-277`), which that sentence does not allow; ADR-046 supersedes it with
  PR 2 (§12).
- **Branch history.** Before #937 there was none for the branch: a transfer recorded the change entry
  `{ field: 'branchId', from, to }` with its effective date, a rehire wrote `branchId` with no branch
  entry, and the roster import wrote none at all. Since #937 the operating branch has a dated history
  (`operatingBranchMoves`, §4.1), written by the action, the transfer, the rehire and the import, and
  the rehire also records its `{ field: 'branchId' }` entry. A "value at a date" helper exists for the
  department (`shared/department-at.ts:41-73`, read by payslips): it sorts the moves by date and takes
  the last one on or before the day. `operatingBranchOn` reads the branch moves through it (§4.2).

### 2.2 Who reads the branch, by the split

- **Attendance.** The expected hours come from, in order: the person's shift assignment, the hours set
  for their department (keyed by the department's per-branch copy), then the branch's default pattern;
  the branch still supplies what a department rule leaves out (`defaultPatternFor`,
  `attendance/day-records/expectations.ts:88-104`). The day row's `branchId` is documented as "the
  payroll/GL axis" (`attendance/day-records/day-record.model.ts:35`; attendance design D8,
  `docs/12-planning/attendance-module-design.md:50`). It leaves the module in the day DTO, the payroll
  feed and three events (§6.1), but nothing outside attendance acts on it, and payroll reads no row
  branch.
- **The status-officer groups** select members by branch AND department on the top-level fields; a
  department or section stands for its copy in every branch (`attendance/status-officers/members.ts:99-107`,
  `expandOrgUnitSelection`).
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
  loads the employee under the `leave.approve` scope (`approveCoversEmployee`, `:841-845`; five
  callers, §8). Balances and the ledger are scoped against the employee
  (`leave-management/leave-balances/leave-balance.controller.ts:31`, `:47`).

### 2.3 The personnel actions engine

- Types: `EMPLOYEE_ACTION_TYPES` (`packages/contracts/src/modules/hr-employee-actions.ts:23-44`,
  `operatingBranchChange` added by #937); the employment group's union `EmploymentActionSchema`
  (`:240-253`). Created through `POST /hr/employees/:id/actions/employment`
  (`employee-management/employee-actions/employee-action.routes.ts:94-100`), gated by
  `employee.manageActions` and loaded under that key's scope, which runs on `branchId`.
- An action dated after today is **scheduled**; the worker task `hr.employeeActions.applyScheduled`
  applies due actions every 10 minutes, in `(effectiveDate, seq)` order
  (`employee-action.repository.ts`, `findDueScheduled`; service `applyDueScheduled`). A past date is allowed and
  applies at once.
- A scheduled action's change entries are empty until it applies.
- `ACTION_AFFECTED_FIELDS` (`action-fields.ts`) lists each type's fields. The overlap warning fires
  whenever another action sharing a field is still scheduled, at any date (`overlapsFor`).
- Apply steps emit their in-process events before `employee.save()` (for example
  `hr.employee.transferred` in `applyTransfer`; the save is in `applyToEmployee`), on the in-process
  tier, which is fire-and-forget (`apps/api/src/platform/kernel/event-bus.ts`). `EmployeeActionApplied`
  is emitted after the save, in `apply`, and since #937 so is `hr.employee.operatingBranchChanged`, on
  the reliable tier (§5.2). `hr.employee.transferred` has no subscriber.

### 2.4 On screen

- The «شروط التوظيف» ("terms of employment") card of the «نظرة عامة» ("overview") tab shows «فرع
  التعيين», and under it «فرع التشغيل», or «نفس فرع التعيين» when the person is not seconded
  (`apps/web/src/modules/hr/employee-management/employees/components/EmploymentView.tsx:44-51`);
  «ملفي» ("my profile", `.../employees/pages/MyProfilePage.tsx`) likewise. Before #937 the branch was
  shown once, as «الفرع».
- `employees.columns.branch` reads «فرع التعيين» (before #937, «الموقع», "location") on the employees
  list's column and filter, the roster field (`.../employees/lib/roster-fields.ts:53`) and «ملفي». A
  «فرع التشغيل» column follows it in the fixed order (`.../employees/lib/employee-columns.tsx:27`,
  `:67-73`, pinned by `employee-columns.spec.tsx`), with its own filter
  (`.../employees/pages/EmployeesListPage.tsx:135`, `:222`, `:417`). There is no column chooser.
- The history tab shows a from → to line when an action changed either branch
  (`.../employees/components/ActionHistory.tsx`, labels at `:18-21`). Before #937 it never showed an
  action's changes.
- The actions menu offers «تغيير فرع التشغيل» with its dialog (`.../components/actions/ActionsMenu.tsx`,
  `CareerDialogs.tsx`), and the transfer dialog warns that a new appointment branch ends a secondment.
- The attendance screens still show the appointment branch only.

## 3. Alternatives considered

| # | Alternative | Why not |
|---|---|---|
| 1 | **A secondment record** with a start, a planned end and a status, beside the employee. | The owner described a branch "next to" the appointment branch, changed by an action with an effective date, like a transfer. A record with a planned end needs its own end job and a second way to end it early. The field, its dated history and the action give the same answers with the engine that already exists. A planned end can be added later as a scheduled «نفس فرع التعيين» action. |
| 2 | **Redefine `branchId` as the operating branch** and add an appointment field. | About 80 gates on the full file (loans, payslips, contracts, the ID card) scope on `branchId`, and so does the code freeze. Every one of them would move to the new field. |
| 3 | **Let readers match either branch** (Q1's alternative B). | Two stamps on every attendance and leave row; the scope matcher takes one branch field per level (ADR-017 §1, `apps/api/src/shared/base/base.repository.ts:253-279`), so the change reaches the shared matcher; and on branch-only collections a department reach is matched on the branch field (`org-scope-match.ts:164-170`), so the second stamp would hand B's department heads A's rows. |
| 4 | **Store the Unit on the leave request when it is filed.** | Reverses ADR-041 decision 4 for every request, transfers included. A live Unit built from the working placement answers the question with no ADR change (§8). |
| 5 | **A stored "seconded" flag.** | It can only disagree with the two branch fields it summarises. |

## 4. Storage and op(D) (shipped in #937)

### 4.1 Fields

- **`operatingBranchId`** (ObjectId) on the employee, top-level beside `branchId`. With no secondment it
  equals `branchId`. After every write it holds op(today) (§4.2).
- **`operatingBranchMoves`**: `[{ from, to, effectiveDate }]`, one entry per change, in the shape
  `departmentAt` already reads (`shared/department-at.ts`, `DepartmentMove`). It is the record of where
  the person worked, not an index: nothing else holds it. Entries are appended in the order they are
  written; the reader sorts them by date.
- **Index** `{ operatingBranchId: 1, status: 1 }` (`ix_operatingBranchId_status`), beside
  `ix_branchId_status`. #937 uses it for the employees list's filter; PR 2 for the daily sheet's
  register and the attendance pickers (§6.2).
- **Readers** in memory fall back to `branchId` when the field is missing (`currentOperatingBranch`:
  `operatingBranchId ?? branchId`), which covers test fixtures inserted raw after the boot backfill.
  Queries filter on `operatingBranchId` only.
- **A row the backfill has not reached.** The backfill (§4.3) runs at every boot until no row lacks the
  field, because it selects `{ operatingBranchId: { $exists: false } }`, and a boot where it fails logs
  a warning and goes on (`hr.seed.ts`, the `migrateOperatingBranch` call). Until a later boot fills it,
  such a row is in no working-placement query (the sheet's register, the status-officer members, the
  pickers, the leave gate), and every in-memory reader reads it as the appointment branch. Accepted:
  the state lasts until the next boot, and an `$or` on a missing field in every working-placement query
  would cost more than it saves. PR 2's reconcile does not run while such a row exists (§5.4).

### 4.2 op(D) and the history helper

`departmentAt(moves, date, current)` is used as it is: its rule does not change
(`shared/department-at.ts`). It sorts by business date, takes the last move on or before D, and before
the first move answers the first move's `from`. `operatingBranchOn(employee, date)` in
`apps/api/src/modules/hr/shared/operating-branch.ts` reads `operatingBranchMoves` through it;
`currentOperatingBranch` answers today's value; `moveOperatingBranch` writes them.

Every write that changes the history:

1. appends the move, dated the Cairo business date of its effective date (`cairoCalendarDate`: an
   action applied "now" at 01:00 Cairo is still the previous day in UTC); a back-dated one is placed by
   its date when read;
2. sets `operatingBranchId = op(today)`;
3. records the change entry `{ field: 'operatingBranchId', from, to }`.

### 4.3 Boot backfill

Idempotent, in the employee migration (`employee-management/employees/employee.migration.ts`,
`migrateOperatingBranch`), for `{ operatingBranchId: { $exists: false } }`:

- the moves are rebuilt from the applied actions' `branchId` change entries, each at the Cairo date of
  its action's effective date. Before the first move, `departmentAt` answers that move's `from`, so no
  entry for the hire is needed. A person never transferred gets no moves;
- a rehire into another branch and a roster import that moved the branch left no entry before #937.
  When the last rebuilt move ends anywhere but today's `branchId`, one closing move to `branchId` is
  added, dated the hiring date when that is after the last move (the rehire), otherwise the day of the
  backfill (the import). Without it op(D) would answer the old branch for every day, today included;
- `operatingBranchId = branchId`.

**Known limit (accepted).** For a person with a recorded transfer who was later moved by a roster
import before #937, the closing move is dated the day of the backfill, 2026-12-20, not the import's
date. For the days between the import and the backfill, op(D) answers the earlier branch. Under Q1 A
the stamp decides who sees a day: when such a day in an unfrozen month is recomputed (PR 2's reconcile
included), it is stamped with the earlier branch. It then shows in that branch's day list and in the
person's month for that branch's readers, a decision on it lands in that branch's queue, and the
current branch's readers do not see it. The import's date is in its audit entry
(`auditImportedUpdate`, `apps/api/src/workforce-import/run.ts:600-617`), but PR 2's reconcile does not
correct moves from the audit: few people are affected, and the backfill has already run. A rehire is
dated its hiring date, so it has no such gap.

## 5. The action, the other writers, and the event

### 5.1 «تغيير فرع التشغيل» (shipped in #937)

- **Type** `operatingBranchChange` in the employment group. Payload `{ operatingBranchId: objectId |
  null }`; `null` means «نفس فرع التعيين» (O-8). Effective date, reason, note and attachment come from
  the shared action shell.
- **Who:** `employee.manageActions`, loaded under that key's scope (O-4). Self-action is refused, as for
  every action.
- **Create checks:** the branch exists and is active, through a helper outside the engine file that
  answers yes or no and never returns a branch document or code (`isActiveBranch`;
  `code-freeze.spec.ts:46-55` keeps the engine away from branch codes); the person is employed (O-6).
- **Apply check:** if the target equals op(effectiveDate) at apply time, the action applies with no
  change and emits nothing. So a change created right after a scheduled transfer, with the same date,
  applies after it (`seq` order) and keeps the person seconded (O-3).

### 5.2 Apply (shipped in #937, with PR 2's nudge)

Write the history as in §4.2, `employee.save()`, then emit `hr.employee.operatingBranchChanged` `{
employeeId, from, to, effectiveDate }` on the reliable tier (outbox, BullMQ, idempotent consumers).
The event is in the contracts event catalog (`packages/contracts/src/events/catalog.ts`).

**Delivery.** `emit(..., { reliable: true })` only writes the outbox row. The relay sends it on at the
next sweep, `platform.outboxSweep`, every minute (`apps/api/src/platform/scheduler/scheduler.tasks.ts`).
The platform's own reliable emitters call `nudgeOutboxRelay()` right after the emit
(`platform/users/user.service.ts`, `platform/files/file.service.ts`, `platform/files/file.processors.ts`,
`platform/notifications/notification.service.ts`, `platform/audit/audit.signals.ts`); HR's other
reliable emits (recruitment, contracts) do not. PR 2 adds the nudge after both of this design's emits
(`employee-action.service.ts`, `apply`; `employee.import.ts`, `applyImportedUpdate`), so a secondment
reaches attendance in seconds rather than in up to a minute.

### 5.3 Transfer, rehire and the roster import (O-3) (shipped in #937)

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

### 5.4 The consumer, in attendance (O-7) (PR 2)

**What reaches it.** The reliable tier delivers an event only to the handlers subscribed when it is
dispatched. `relayOutbox` marks every pending row `dispatched` whether or not anybody subscribes, a
dispatched row is deleted 30 days after its event, and nothing replays one: "a consumer reconciles from
the records, not by replaying events" (`apps/api/src/platform/kernel/event-bus.ts`, `relayOutbox`,
`dispatchReliable`; `platform/kernel/outbox.model.ts`). So every `hr.employee.operatingBranchChanged`
emitted between #937 and PR 2's deploy reaches no consumer, and PR 2 catches up from the records (the
reconcile, below).

**The subscription.** `hr.module.ts` `eventSubscriptions` gains `{ event:
'hr.employee.operatingBranchChanged', handlerId: 'attendance.onOperatingBranchChanged' }`. The handler
only enqueues one job, so the work is retried by the queue: `dispatchReliable` records the event as
handled (`processed_events`) before it calls the handler, so a handler that throws is never called
again for that event. The job: queue `scheduled` (the history backfill's queue), name
`hr.attendance.operatingBranchChanged`, BullMQ `jobId` and `context.eventId` both the event id
(`apps/api/src/infrastructure/queue/jobs.ts`, `enqueue`), so a second delivery adds nothing; the
queue's default 5 attempts. The handler and the job live in a new file,
`attendance/operating-branch/operating-branch.consumer.ts`, listed in `hr.module.ts`
(`eventSubscriptions`, `jobHandlers`).

**The job**, for the person in the payload. It reads the employee; it does not use the payload's `to`.

1. **The floor** is `firstUnfrozenDay(employeeId)`, a new function in
   `attendance/day-records/frozen-floor.ts`: the first day of the month after the person's newest
   frozen day row (`hr_attendance_days` with `frozenAt` set, read newest first through
   `ux_employee_workDate`), or no floor when none is frozen. It reads attendance's own freeze rather
   than `payrollRunService.frozenPeriods()`: payroll already imports attendance
   (`payroll/runs/attendance-freeze.port.ts`), and attendance never unfreezes a row. A floor is needed
   because `computeDay` refuses only an existing frozen row; without one the walk would insert a missing
   row into a frozen month. A month reopened by a cancelled payroll run lies below the floor; its next
   freeze recomputes every day of the month (`freezePeriod`), with op(D).
2. **Recompute** the person's days from `max(effectiveDate, floor)` to today by starting a
   history-backfill run for that one person: `attendanceBackfillService.start(ctx, { employeeIds: [id],
   from, to: today, scope: 'all' })` (`attendance/backfill/attendance-backfill.service.ts`), with a
   context that has no user, as `national-id-card-cut.ts` builds its `systemContext`. That is the
   existing chunked path: chunks of at most 31 days, each day computed by `computeDay` inside its own
   try/catch, frozen days counted (`skippedFrozen`), failed days counted with their error
   (`failedDays`, `lastError`), and a run that can be resumed from its record. Not
   `recompute(ctx, input)` (`day-record.service.ts`), the request path, which caps at 92 days and stops at
   the first error; not `recomputeSpanForEmployee`, which caps at 366 days and returns at the first
   error. When the window is empty (the floor is after today), the job does nothing.
3. **Restamp the current items** with the stored `operatingBranchId`, which is op(today), never with
   the payload's `to`: a back-dated move older than a later one leaves today on the later branch
   (`moveOperatingBranch`, pinned by `operating-branch.spec.ts`), and the jobs of two events can run in
   either order. Current items are the active phone registration (`employeeBranchId`,
   `mobile/mobile-device.repository.ts`) and the shift assignments that cover today or later (`toDate`
   null or not before today; their `branchId`, `assignments/shift-assignment.repository.ts`). The
   assignment keeps its shift; shifts carry no branch. An assignment that ended before today keeps its
   stamp.
4. **Enrolments are not restamped.** An enrolment is a filing snapshot of one mapping on one physical
   device (the `employeeBranchId` comment in `enrollments/attendance-enrollment.service.ts`). A
   restamp would hide A's mapping from A's device administrator and show B a mapping on a machine B
   does not own. Punches take op(D) whatever the device (§6.1); to punch at B, the person is enrolled on
   B's device by B's device administrator, as any new arrival is, and that enrolment takes the current
   operating branch.

A back-dated change recomputes the days in its window, which take op(D). It does not restamp current
items to a past branch, and it does not move a punch, decision or regularization already written in the
window: each keeps the stamp it was written with and stays in the queue it was filed in.

Leave subscribes to the event on its own, in PR 3 (§8).

**Catching up: the reconcile at PR 2's deploy.** A one-time go-live step,
`reconcileOperatingBranchMoves` in `attendance/operating-branch/operating-branch.reconcile.ts`, started
from `apps/api/src/server.ts` beside the HR go-live steps: the API only, not awaited, skipped under test,
as `startHrWorkingHoursGrantsGoLive` is (`server.ts:62-69`, `:115`; `go-live/working-hours-grants.ts:148-156`).
Not from `hr.seed.ts`: the seed runs inside `bootPlatform`, which the worker, `seed.ts` and the CLIs also
call, and the worker boots the new build first while the old API still serves
(`working-hours-grants.ts:35-39`). `bootPlatform` has run the seed, and so `migrateOperatingBranch`,
before `server.ts` starts the step (`server.ts:38`). It is recorded in `hr_go_live_runs` under
`attendance:operating-branch-reconcile:v1` (`go-live/go-live-run.model.ts`, `isHrGoLiveRunDone`; the
pattern of `switchDefaultJobToSpecialist` in `recruitment/default-job.backfill.ts`, which records its
run after the work). For each employee with an `operatingBranchMoves` entry dated on or after their
floor (a move in an unfrozen month), it runs the job above with one difference: the run starts at the
floor, `firstUnfrozenDay(employeeId)`, not at the move, or at the person's oldest day row
(`ux_employee_workDate`) when nothing of theirs is frozen. The rows a recompute stamped wrong before
PR 2 are the days before a transfer that were recomputed after it: `computeDay` stamped them with the
current `employment.branchId`, the new branch (`day-record.service.ts:1022`). It does not run while any
employee lacks `operatingBranchId` (§4.1). A failure is logged and the run is not recorded, so the next
start of the API repeats it; repeating is safe, because computing a day twice writes the same row. A
day that fails inside a run is counted on that run (`failedDays`, `lastError`), and the run is resumed
from the history-backfill screen (`POST /hr/attendance/backfills/:id/resume`). Days the old API
recomputes during the deploy's hand-over, mostly today's, keep its stamp until the new code recomputes
them. It covers every event emitted since #937 (secondments, transfers, rehires, imports), the
transfers the boot backfill rebuilt, whose unfrozen past days were stamped with today's branch (§13),
and a crash between a save and its outbox row (§11).

**Manual repair** for one person: `POST /hr/attendance/days/recompute` with `employeeId`, `from` and
`to` (key `attendance.recompute`, at most 92 days, `attendance/day-records/day-record.routes.ts`), or a
history-backfill run for that person (`POST /hr/attendance/backfills` with `employeeIds: [id]` and
`scope: 'all'`, the same key). The restamp of current items follows the next change. Re-recording the
action is no repair: a change to the branch already in force on that date records and emits nothing
(`moveOperatingBranch` returns null).

## 6. Who sees and who acts (Q1: A, decided)

### 6.1 Rows carry the branch the day was worked at

Each attendance row keeps one branch stamp, now written from op(D) for the day D it describes, or from
the current operating branch for current items. The field names do not change:

| Rows | Stamp written at |
|---|---|
| day records `branchId` | `attendance/day-records/day-record.service.ts:1022` (`computeDay`) |
| punches `employeeBranchId` | `attendance/punches/punch.service.ts:155-162` (manual), `:309-358` (import); phone `attendance/mobile/mobile-punch.service.ts:765-766` |
| regularization punches `employeeBranchId`: written today as null and filled at boot from the punch's branch (`attendance/attendance.migration.ts:64-81`). From PR 2 written explicitly at approval with the regularization's own `branchId`, which is op(workDate) as read when it was filed, so the request, its punches and its day agree. `attendance.migration.ts` does not change: its fill matches only a null `employeeBranchId`, which new rows no longer have. | `attendance/regularizations/regularization.service.ts:433-462` |
| decisions, regularizations: op(workDate) | `attendance/decisions/decision.service.ts:170` (`createRecorded`), `regularization.service.ts:174` |
| current items: shift assignments' `branchId`, phones' and punch attempts' `employeeBranchId`, the current operating branch | `attendance/assignments/shift-assignment.service.ts:108`; phones `mobile-punch.service.ts:566`; punch attempts `mobile-punch.service.ts:452` |
| enrolments' `employeeBranchId`: the current operating branch when the enrolment is made or re-pointed to another person; never restamped afterwards (§5.4) | `attendance/enrollments/attendance-enrollment.service.ts:106`, `:143-154` |
| leave requests `branchId`, `departmentId`, `sectionId` | `leave-request.service.ts:427-429` (§8, PR 3) |

The repositories and their scopes do not change: the operating branch's readers reach these rows
through their existing branch grants, and the appointment branch's readers no longer do for the seconded
days. Department-scoped readers are not narrowed on the attendance collections today
(`apps/api/src/shared/base/org-scope-match.ts:18-20`, `:151-154`); that stays as it is and is reported
in §13.

**Where the day row's `branchId` leaves the module.** It becomes the branch the day was worked at, and
it means that wherever it goes: the day DTO (`AttendanceDayDto.branchId`, its comment at
`packages/contracts/src/modules/hr-attendance.ts:1342`); the payroll feed (`ATTENDANCE_FEED_FIELDS`,
`:1918-1931`, the owner-approved binding contract, whose field list and order do not change, only what
the value means on a seconded day); and the events `hr.attendance.dayComputed` and
`hr.attendance.dayAbsent` (`AttendanceDayPayloadV1`, `:1867-1872`, emitted in `computeDay`) and
`hr.attendance.overtimeApproved` (`AttendanceOvertimeApprovedPayloadV1`, `:1904-1909`, emitted in
`attendance/overtime/overtime.service.ts`). Payroll reads no row branch (`CONTRIBUTION` in
`attendance-quantities.ts`), and no handler in the API subscribes to the three events. PR 2 corrects the
two comments (`day-record.model.ts:35`, `hr-attendance.ts:1342`), attendance design D8 and its two
restatements (`attendance-module-design.md:50`, `:158-161`, `:516`); ADR-046 records the meaning (§12).

### 6.2 Listing and loading people: the working placement at named call sites

Some attendance and leave paths list or load **people**, not rows. From PR 2 they read the employee
repository through three named methods that match the reader's scope on the working placement instead
of the appointment placement. The shared `scopeSelector`, the per-key rules and
`BaseRepository.scopeFilter` do not change, and every other employee read stays on the appointment
branch.

```ts
// employee-management/employees/employee.repository.ts (PR 2)
listWorkingAt(filter: EmployeeListFilter, cap: number, scope?: ScopeSelector): Promise<EmployeeDoc[]>;
getWorkingById(id: string, scope?: ScopeSelector): Promise<EmployeeDoc | null>;
getWorkingOrAppointedById(id: string, scope?: ScopeSelector): Promise<EmployeeDoc | null>;
```

`listWorkingAt` replaces `listAllForSheet` for attendance, with the same cap and the same in-memory code
order; the sheet is `listAllForSheet`'s only production caller, so PR 2 deletes it (§12). Its `branchId` filter is read as #937's `operatingBranchId` list filter
(`employee.repository.ts:945-948`, index `ix_operatingBranchId_status`), so the shared `branchId` clause
(`:943-944`) is not edited. `getWorkingOrAppointedById` passes a reader who reaches the person by either
placement: the working one, or the appointment one through the ordinary `scopeFilter`. With no scope
each method reads unscoped; with `own` each answers the caller's own record only (`ownerUserField:
'userId'`), as `scopeFilter` does.

**The working scope rule** is one private method, `workingScopeFilter(scope)`, async because it reads
department copies:

| Scope | Matches |
|---|---|
| organization | everybody |
| branch, home or reach | `operatingBranchId` in the branches: `orgScopeMatch(selector, { branch: 'operatingBranchId' })` |
| department, home or a reach's copies | for each copy d, at branch b, of company-wide entry c: `{ operatingBranchId: b, departmentId: { $in: every copy of c } }`, ORed. A person who is not seconded matches by their own department, as today; a seconded person matches the copy at their operating branch and no other. A department created before the catalog has no c and matches `{ operatingBranchId: b, departmentId: d }`. A reach's whole branches are matched as in the row above. |
| section | `{ sectionId, $expr: { $eq: ['$operatingBranchId', '$branchId'] } }`: a seconded person is in no section, at either branch |
| own | the caller's own record |

It builds on `orgScopeMatch` (`apps/api/src/shared/base/org-scope-match.ts`), which takes a field map:
the branch level is that function with `operatingBranchId` where `scopeFilter` passes `branchId`. The
department and section clauses are two exported pure functions in a new file,
`employee-management/employees/working-placement.ts`: `workingDepartmentMatch(departmentIds, copies)`
and `workingSectionMatch(sectionIds)`, beside the working-department rule (§7.2). For a scope, the
copies (each named copy's branch and catalog entry, and every copy of those entries) are read once per
call through `departmentCopiesFor` (§7.2), from the department repository
(`findByCatalogIdsSystem`, `apps/api/src/platform/organization/departments/department.repository.ts:30-43`).
The status-officer members query uses the same two functions, so a department means the same thing to a
group as to a scope. A group's department still stands for every branch's copy: `filterQuery` keeps
`expandOrgUnitSelection` (`status-officers/members.ts:89-98`) and hands the expanded ids, not the raw
ones, to `workingDepartmentMatch`, which then matches each copy at its own branch. So a group naming
Maadi's Operations still covers the people working in Giza's Operations, a person seconded there from
Maadi included. `filterQuery` stays pure: it builds the copies from the unit catalog it is handed
(`UnitCatalog.departments.all`, `members.ts:40-51`), whose department options carry their branch as
`parentId` and their catalog entry as `catalogId` (`department.service.ts:55-57`).

The call sites:

| Call site | Today | From PR 2 |
|---|---|---|
| The daily sheet's register (`resolveSheetDay`, `day-record.service.ts:616-735`: own scope `:636`, the read `:646-658`, the row `:716-718`) | `listAllForSheet` under the reader's scope | `listWorkingAt`. Own scope compares the branch filter with `currentOperatingBranch(own)`. The row's `branchId` is op(D) (§6.4). |
| The person's month, period summary and per-employee export (`employeePeriodScoped`, `day-record.service.ts:468-493`; callers `day-record.controller.ts:83`, `employeeSummary` `:259-280`, `attendance-export.ts:150`) | `listEmployees({ ids: [id] })` under the reader's scope (the appointment branch), then every day | `getWorkingOrAppointedById`, then only the days whose op(D) the reader reaches: `selectorBranches(scope)` (`apps/api/src/shared/types/index.ts:294-308`), where `'all'` keeps every day. The summary's figures and the export add up exactly those days. A person's own month (`employeePeriodMine`, `employeeSummaryMine`) is not filtered. |
| The status-officer groups' members (`status-officers/members.ts`, `filterQuery`, `:99-107`) | `branchId`, `departmentId`, `sectionId` | `operatingBranchId`, with the department and section criteria through `workingDepartmentMatch` and `workingSectionMatch`. Read at organization scope as today (`members.ts:25-31`), so this is a change of fields, not of scope. Coverage is then decided per day (§7.4). |
| The enrolment picker (`apps/web/src/modules/hr/attendance/pages/DeviceHealthPage.tsx:73`, `:79`) and the shift-assignment picker (`pages/AssignmentsPage.tsx:45`), both `searchEmployees` (`attendance/api/attendance-api.ts:68-69`) | `GET /hr/employees` under `employee.view`, the appointment branch, a full `EmployeeDto`, read through `ix_list_branch_created` (`apps/api/tests/integration/hr-advisor-indexes.spec.ts:245-282`) | Two new routes, `GET /hr/attendance/assignments/employees` (key `attendance.assign`, `assignments/shift-assignment.routes.ts`) and `GET /hr/attendance/enrollments/employees` (key `attendanceDevice.manage`, `enrollments/attendance-enrollment.routes.ts`), `?search=&limit=` (limit at most 20). Each answers `listWorkingAt({ employed: true, search }, limit, scopeSelector(ctx, key))` as `AttendanceEmployeeOptionDto[]` (§6.4), so no employee-file field reaches a reader who may not open the file. A branch-scoped read goes through `ix_operatingBranchId_status`; no new index. The refused-attempts filter (`mobile/pages/RefusedAttemptsPage.tsx:255`) filters rows already in the reader's reach, not a picker for a write, and stays on `GET /hr/employees`. |
| The leave HR step's gate (`approveCoversEmployee`, §8), PR 3 | `findById(id, approveScope)` | `getWorkingById(id, approveScope)` |

**Enforced.** A source spec, `apps/api/src/modules/hr/attendance/operating-branch-guards.spec.ts` (new,
beside `punch-source-guards.spec.ts`, `enrollment-guards.spec.ts` and `attendance-scope-guards.spec.ts`),
refuses in the non-spec sources under `attendance/`:

1. `employment.branchId`;
2. `employment.departmentId`, the text only: it lets through a read of the top-level `departmentId`,
   which `day-records/working-department.ts` (§7.2) and the working-hours page's recompute query and
   head count (§7.1) make;
3. the appointment branch read off an employee document: `employee.branchId`, `subject.branchId`,
   `member.branchId`, `own.branchId` (the names attendance gives an employee document);
4. a scoped employee read that is not one of the three methods: `employeeRepository.listEmployees(`,
   `.listAllForSheet(`, `.listAllInScope(`, `.findByCodesInScope(`, or `.findById(` with a second
   argument. The status-officer reads at organization scope (`listForAudience` and `countForAudience`
   with `EVERYWHERE`) carry the group's own rule and stay allowed.

Besides the lines §6.1 (the stamps), §6.2 (the people reads) and §7.1 move, one line matches today:
`day-records/expectations.ts:181` (rule 3) reads `employee.branchId` off an `ExpectationSubject`
(`:41-46`), not an employee document. PR 2 renames the subject's `branchId` and `departmentId` to
`operatingBranchId` and `workingDepartmentId`, so its two callers (`day-record.service.ts:533-541`,
`status-officers/unsettled.ts:238-246`) name what they now pass: op(D) and the working department on D.

The register is current state, as it is today after a transfer: a person whose secondment has ended
leaves B's register, and B's readers no longer open the person's month, while B's rows for the days they
worked there stay in B's day list and in B's decision and regularization queues.

### 6.3 What each branch sees

| | Operating branch (B) | Appointment branch (A) |
|---|---|---|
| The employee page and file | no | yes |
| The daily sheet, decisions, regularizations for days at B | yes | no |
| Writing a decision or a direct regularization for a day at B (§6.5) | yes | no |
| The person's attendance month (`EmployeeMonthPage`), its summary and its export | yes, for the days at B; the summary names both branches and the job title (§6.4), so the page no longer needs `useEmployee` (`EmployeeMonthPage.tsx:78`) | yes, for the days at A |
| Leave requests filed, or still pending, while at B | yes, and acts on the HR step | no |
| Leave balances and ledger | no | yes |
| Payroll, contracts, papers | no | yes |

Filing leave on someone's behalf stays on the employee page (`EmployeeLeaveTab.tsx:89`, `leave.profile.fileOnBehalf`), so only A's HR
can do it for a seconded person.

### 6.4 API and DTO additions (PR 2)

- **`AttendanceEmployeeSummaryDto`** (`packages/contracts/src/modules/hr-attendance.ts:911`) gains
  `employeeBranch: LocalizedString | null` (the appointment branch), `employeeOperatingBranch:
  LocalizedString | null` (op(to), the period's last day, the day the roster is read for) and
  `employeeJobTitle: LocalizedString | null`, resolved in `figuresFor` through `resolvePlacements`, as
  the sheet resolves its names.
- **`AttendanceSheetRowDto`** (`:1075`): `employeeBranch` stays the appointment branch's name;
  `branchId` becomes op(D) (it was `employment.branchId`, `day-record.service.ts:718`); a new
  `employeeOperatingBranch: LocalizedString | null` names op(D).
- **`AttendanceEmployeeOptionDto`**, new: `{ id: string; code: string; name: string }`, the pickers'
  answer (§6.2).
- **The exports.** `ATTENDANCE_REPORT_COLUMNS` (`attendance/day-records/attendance-report.ts`): the
  `branch` column is headed «فرع التعيين» / "Appointment branch", and a new `operatingBranch` column,
  «فرع التشغيل» / "Operating branch", follows it. `ReportRow` gains `operatingBranch: LocalizedString |
  null`: the sheet export takes it from the row (op(D)); the per-employee export (`employeeRowsFor` in
  `attendance-export.ts`) from op(D) of each day. The column order is the owner's acceptance test
  («column order and headers (ar/en)», `attendance-report.ts:51`), pinned in `attendance-report.spec.ts`; the change is shown to him in PR 2's
  screenshots.
- **The month header.** `EmployeeHeader` (`apps/web/src/modules/hr/attendance/views/view-types.ts:119-129`)
  gains `operatingBranch?: string | null`, drawn by `views/EmployeeAttendanceView.tsx` as «فرع التشغيل»
  under the branch when it differs. It is fed from the summary in `EmployeeMonthPage.tsx:135`,
  `components/EmployeeAttendanceTab.tsx:112` and `pages/MyAttendancePage.tsx:213`.
- **The offline copy** caches the person's own summary (`hr.myAttendanceSummary`,
  `apps/web/src/modules/hr/offline.ts:90-102`, shapeVersion 1). PR 2 raises it to 2 and updates its pin,
  the fixture and the shape hash (`apps/web/src/platform/offline/allow-list.spec.ts:326-330`), as #937 did
  for `hr.mySummary`.

### 6.5 Who may write for a day at B (PR 2)

A decision and a direct regularization load their subject with no scope (`decision.service.ts`,
`create`, `:91-105`; `regularization.service.ts:127-133`) and check only the key (`attendance.decide`,
`attendance.decideRegularization`). That predates this design (§13), but under Q1 A it would let A's HR
write a decision for a day at B that lands in B's queue. PR 2 adds a reach check at create: the writer's
grant for the key must reach the day's stamped branch, op(workDate), that is,
`selectorBranches(scopeSelector(ctx, key))` is `'all'` or contains it. An organization-wide grant
passes; a branch, department or section grant passes for its own branch or reach. An `own` grant
answers `'all'` there and passes, as it passes the list today (§13). A status officer's outcome is not
checked here: its authority is the group, which must cover that day (§7.4).

## 7. Attendance follows the operating branch (PR 2)

### 7.1 The rule, enforced

Every attendance read of a person's branch goes through `operatingBranchOn(employee, D)` for a day D,
or `operatingBranchId` for current items, and every read of their department through the working
department (§7.2). The source spec of §6.2 enforces it. The 28 reads of `employment.branchId` today fall
into:

| Reads | Uses |
|---|---|
| The day's expected hours (`day-record.service.ts:953-956`, `day-records/day-inputs.ts:194-211`, `status-officers/unsettled.ts:238-245`); the pattern cache key becomes (op(D), working department) | op(D), and the working department on D (§7.2) |
| The cross-branch punch flag (`day-record.service.ts:990`, `day-inputs.ts:308`, `day-records/derive-day.ts:331`, `:594`) | op(D) |
| The decision window (`decision.service.ts:141-145`; `status-officers/officer.service.ts`, `insideDirectWindow`, `directWindows`, read for the page in `myDays` and for each row in `toDayDto`) | op(D), through one shared helper, `approvalAfterDaysFor(pairs)` in a new file `attendance/decisions/decision-window.ts`: keyed per (employee, day), one settings read per distinct op(D). `createRecorded`, `insideDirectWindow` and `directWindows` read it, so the officers' page and the save agree. |
| Manual and imported punches | op(D) of the punch's day |
| Regularization punches | the regularization's own `branchId` (§6.1) |
| The phone's pattern (`mobile-punch.service.ts:266-270`), read once for every date the card shows | current: `operatingBranchId` and the working department today (§7.2) |
| The phone's punch (`mobile-punch.service.ts:765-766`) | op(D) of its work date, for both `branchIdAtPunch` and `employeeBranchId` (§6.1): the phone stands in no branch's wall, so the punch is placed where its owner works that day and raises no cross-branch flag |
| The summary roster (`figuresFor`, `day-record.service.ts:533-545`), read once for the period's last day ("the hours they are held to now") | op(to), with the working department on `to` |
| The exports: the sheet (`day-records/attendance-export.ts:100`) and per employee (`employeeRowsFor`) print both «فرع التعيين» and «فرع التشغيل» (§6.4) | op(D) and the appointment branch |

One read of `employment.departmentId` outside these also moves. Saving department hours recomputes the
current month for the people of the changed departments, selected by `employment.departmentId`
(`attendance/working-hours/working-hours.routes.ts:98-128`, the query at `:110-114`). From PR 2 it
selects, on the top-level `departmentId`, the people whose working department on some day of the month
is a changed one: the changed departments' own people, plus everyone whose department is another copy
of the same company-wide entry and whose operating branch is the changed copy's branch, today or by a
move dated this month. A change to B's hours then reaches a person seconded to B, and a change to A's
hours still recomputes them for the days at A.

The same page's head count per department copy (`working-hours.routes.ts:54-57`, a `$group` on
`employment.departmentId`) counts, from PR 2, the people whose working department today is that copy.
It groups on `departmentId` and `operatingBranchId` and maps each pair through `workingDepartmentAt`
(§7.2), with the departments the route already reads (`:46-49`, their `branchId` and `catalogId`). So
B's Security row counts the person seconded to B, whose hours it sets, and A's row no longer does.

### 7.2 The working department (Q2, decided)

On day D the working department is the person's own department when it sits at op(D); otherwise op(D)'s
copy of the same company-wide entry (`catalogId`), or none when op(D) has no copy or the department
predates the catalog. The rule holds for everyone, not only the seconded: for a day before a transfer,
op(D) is the old branch while `employment.departmentId` is already the new branch's copy, and the rule
answers the old branch's copy.

The rule is written once, outside attendance, so leave (§8) uses it without importing attendance. In
`employee-management/employees/working-placement.ts` (PR 2), exported from the employees barrel
(`employee-management/employees/index.ts`):

- `departmentCopiesFor(departmentIds)` reads those departments (their `branchId` and `catalogId`) and
  every copy of those catalog entries (`findByCatalogIdsSystem(catalogIds)`,
  `apps/api/src/platform/organization/departments/department.repository.ts:30-43`) in two queries;
- `workingDepartmentAt(departmentId, branchId, copies)`, pure: the department itself when it sits at
  that branch, otherwise that branch's copy of its entry, or null;
- `workingDepartmentOn(employee, D, copies)`, pure: `workingDepartmentAt` of the person's top-level
  `departmentId` at op(D). Every writer sets it with `employment.departmentId` (`applyTransfer`,
  `employee-action.service.ts:693-696`).

Attendance resolves it up front for a batch, because `loadDayInputs` (`day-records/day-inputs.ts`) loads
once and its `assemble` is synchronous. `workingDepartments(employees)`, in a new file
`attendance/day-records/working-department.ts` exported from the `day-records` barrel, calls
`departmentCopiesFor` once for the batch and returns `on(employee, D): string | null`, which is pure.
`computeDay`, `loadDayInputs`, `figuresFor`, `unsettled.ts` and the phone's pattern
(`mobile-punch.service.ts:266-270`) call it, and the department-hours recompute through `computeDay`;
its selection and the page's head count read the top-level `departmentId` (§7.1). No file under
`attendance/` reads `employment.departmentId` (§6.2, rule 2). Leave imports `departmentCopiesFor` and
`workingDepartmentOn` from `employee-management/employees`, the barrel it already imports
(`leave-request.service.ts:53`), never from `attendance/`: the `attendance/day-records` barrel re-exports
`day-record.service.ts`, which imports leave (`:49`), so that import would close a cycle.
From HR, `working-placement.ts` imports only `hr/shared/operating-branch.ts` (beside the platform's
department repository), so the barrel leave already imports gains no path back to leave. It is derived, never stored, so a
department change at A carries over.

It is used for the department's hours (the second step in §2.2), the status-officer groups (a group of
"B + B's Security" matches people working at B whose department is any copy of Security), and the leave
Unit (§8).

### 7.3 What a seconded person's day looks like

The shift assignment if they have one; otherwise B's Security hours if B has them; otherwise B's pattern.
B's start, break and grace fill whatever the department rule leaves out. A punch on B's device raises no
cross-branch flag.

### 7.4 Status-officer coverage, per day

A group covers an (employee, day), not an employee. An unsettled day belongs to the officers whose
group covers op(D) and the working department on D; the group's other criteria (job title, manager) and
its include and exclude lists are read off the current record, as today. So B's officers settle a
seconded person's days at B, A's officers keep the days before the move, and when the secondment ends
B's unsettled days stay with B's officers.

- **Candidates.** `membersOfAll` (`status-officers/members.ts`) selects by the working placement today
  (§6.2), plus anyone with an `operatingBranchMoves` entry dated in the listing range (`listingFromOf`,
  `unsettled.ts`) whose `from` or `to` is one of the group's branches.
- **Per day.** `myDays` (`officer.service.ts:133-178`) keeps a (member, D) pair from `unsettledDays`
  (`unsettled.ts:221-283`) only when one of the reader's groups covers it on D, through a new pure
  `coversDay(group, employee, D, on)` in `members.ts`, beside `memberQuery`. `on` is the batch
  resolver `on(employee, D)` that `workingDepartments` returns for the listed members (§7.2), not the
  employees barrel's three-argument `workingDepartmentOn`.
- **The save.** `coveredSubject` (`officer.service.ts:277-301`) asks a new
  `groupsCoveringDay(employeeId, workDate, groups, units)` instead of `groupsCovering`, so an officer
  settles only the days their group covers.
- **The window.** `insideDirectWindow` and `directWindows` key per (employee, day), through
  `approvalAfterDaysFor` (§7.1).

## 8. Leave (PR 3)

- **The Unit stays live (ADR-041 decision 4 unchanged)** and is built from the working placement:
  `{ branchId: operatingBranchId, departmentCatalogId: the person's department's catalog entry,
  departmentId: the working department or null }` (`unitOf`, `leave-request.service.ts:138-148`). The
  working department is today's, through `departmentCopiesFor` and `workingDepartmentOn` from the
  employees barrel (§7.2); the snapshot and both restamps below read it the same way. The
  chain is the company-wide department's, as for everyone. The direct manager's step is unchanged (per
  person, already cross-branch, `leave-request.repository.ts:110-121`).
- **The snapshot** (`branchId`, `departmentId`, `sectionId`) is written from the working placement when
  the request is filed (`insertReserved`, `leave-request.service.ts:427-429`): the operating branch, the
  working department or null, and `sectionId` null for a seconded person.
- **The restamp on the event.** Leave subscribes to the event itself, not through attendance's job:
  `{ event: 'hr.employee.operatingBranchChanged', handlerId: 'leave.restampOnOperatingBranchChanged' }`
  in `hr.module.ts`. A failed attendance recompute then neither blocks nor retries it, and attendance
  stays out of leave's collection. Like attendance's (§5.4), the handler only enqueues one job, because
  `dispatchReliable` never calls a handler again for an event it has recorded
  (`apps/api/src/platform/kernel/event-bus.ts:100-108`): queue `scheduled`, name
  `hr.leave.operatingBranchChanged`, BullMQ `jobId` and `context.eventId` both the event id, the queue's
  default 5 attempts with exponential backoff (`apps/api/src/infrastructure/queue/jobs.ts:100`,
  `:110-111`). The job calls a new `leaveRequestService.onOperatingBranchChanged(employeeId)` and lets
  its error through, so the queue retries it. The handler and the job live in a new file,
  `leave-management/leave-requests/operating-branch.consumer.ts`, listed in `hr.module.ts`
  (`eventSubscriptions`, `jobHandlers`); a job that fails every attempt is repaired as §11 says. It
  rewrites `branchId`, `departmentId` and `sectionId` from the current working placement
  on every request of that person in `LEAVE_PENDING_STATUSES` (`pendingManager`, `pendingHr`,
  `pendingApproval`), through a new `leaveRequestRepository.restampPending(employeeId, placement)`. The
  Unit is not stored: `unitOf` rebuilds it from the working placement at every step, so it follows
  with no write, and the pinned rungs (`approvalChainShape`) are not touched. Decided requests keep their
  stamp.
- **The substitute («البديل»)** came after this design (`leave-management-design.md` §17). The
  colleagues offered (`substituteCandidates`), and the department and branch that say who is asked for
  one (`leaveSubstituteDepartmentService.asks`), read the registered placement; PR 3 reads the working one in both.
- **The restamp at PR 3's deploy.** The same rewrite, once, for every person whose pending requests'
  stamp differs from their working placement: the people seconded, or whose secondment ended, between
  #937 and PR 3. A go-live step, `restampPendingLeaveToWorkingPlacement` in a new file
  `leave-management/leave-requests/operating-branch-restamp.ts`, started from `apps/api/src/server.ts`,
  the API only, not awaited and skipped under test, for the reasons given for the reconcile (§5.4), and
  recorded in `hr_go_live_runs` under `leave:operating-branch-restamp:v1`, in one transaction with its
  run row, as `go-live/working-hours-grants.ts` does. A failure rolls back the restamp and the row
  together and is logged, and the next start of the API runs it again. A request the old API files for
  a seconded person during the deploy's hand-over, after the step has run, keeps the appointment stamp
  until the person's next operating-branch change. Nothing detects it; the only other repair is the
  step shipped again under a new mark, a code change and a deploy (§11).
- **The HR step's gate** (`approveCoversEmployee`, `leave-request.service.ts:841-845`) loads the person
  with `getWorkingById` (§6.2), so B's HR passes and A's does not. Its five callers move with it, as
  Q1 A intends: `decide` (`:599`, including an approve-holder deciding the manager's step, `:600`),
  `earlyReturn` (`:1212`), `cancel` (`:1253`), `attachTarget` (`:1354`, which the Files authorizer
  reaches, `leave-request.file-access.ts:37`) and the visibility fallback in `getById` (`:1484`). So B's
  HR may decide, cancel, end early, attach to and open a seconded person's requests; A's HR keeps what
  its `leave.view` scope reaches on a request's own stamp, which is the requests decided while the
  person was at A.

## 9. The crews and the armoury (PR 3)

- The directory seam gains `operatingBranchId?: string` (`DirectoryEmployee`,
  `apps/api/src/platform/directory/index.ts:24-69`). It is optional, so the hand-built fixtures in other
  modules' specs (`consumable-issue.spec.ts`, `line-custody.spec.ts`, `weapon-license.service.spec.ts`
  and others) still compile and read as "not seconded". `DIRECTORY_FIELDS` projects it
  (`employee.repository.ts:75-77`), and `toDirectoryEmployee` maps it
  (`apps/api/src/modules/hr/directory-seams.ts:61-65` for the input, `:90` beside `branchId`).
- The Operations crew pool, member card, save gate and captain card, and the ATM crew pool and person
  facts, read `operatingBranchId ?? branchId` (the sites in §2.2). A board for a future date reads the
  current operating branch, as it reads every other placement.
- **Weapon handover (O-9, on the recommended answer).** The clerk must reach the person's operating
  branch, `operatingBranchId ?? branchId` from the seam, in place of the directory branch
  (`weapon.service.ts:304-308`, the second `mayActForBranch` test). B's armoury arms B's crew; A's no
  longer arms a person seconded away, as A no longer crews them. If the owner answers "either branch",
  the condition accepts a clerk who reaches either branch (one more `mayActForBranch` test), and the
  PR 3 test for A's clerk is reversed. ADR-046 does not name the armoury (§12): whichever the answer,
  PR 3 records it.
- Every other directory consumer stays on the appointment branch: fleet's driver registry
  (`apps/api/src/modules/fleet/driver-profiles/driver-profile.service.ts:279`, `:341`), IT and gold.

## 10. Screens

New keys go in `apps/web/src/platform/localization/i18n.ts`, Arabic and English. The first five rows and
the history tab shipped in #937; the daily sheet and the attendance month pages come with PR 2.

| Where | What | Keys (Arabic / English) |
|---|---|---|
| «نظرة عامة» → «شروط التوظيف» | «فرع التعيين» replaces «الفرع»; under it «فرع التشغيل», or «نفس فرع التعيين» when not seconded. The same on «ملفي». | `employees.columns.branch` «فرع التعيين» / "Appointment branch" and `employees.columns.operatingBranch` «فرع التشغيل» / "Operating branch" (one key per name, shared with the list); `employees.placement.sameAsAppointment` «نفس فرع التعيين» / "Same as the appointment branch" |
| The actions menu | «تغيير فرع التشغيل» beside «نقل» ("transfer"), for `employee.manageActions` holders while the person is employed. The dialog: the current operating branch, the new one («نفس فرع التعيين — <name>» first, then the other active branches), the reason, the effective date, the note, the attachment, the overlap warning. The rehire dialog's branch also reads «فرع التعيين». | `employees.actions.operatingBranch.title` «تغيير فرع التشغيل» / "Change operating branch" |
| The transfer dialog | The branch field reads «فرع التعيين». While seconded, when the branch is changed, it warns «سيعود فرع التشغيل إلى فرع التعيين الجديد». Its out-of-date code hint (`employees.actions.transfer.codeHint`) is not changed by this work: reported in §13. | `employees.actions.transfer.endsSecondment` / "The operating branch will return to the new appointment branch" |
| The employees list | `employees.columns.branch` becomes «فرع التعيين» (also on the roster field and «ملفي», which show the appointment branch). A new column «فرع التشغيل» joins the fixed order after it, with a filter. B's HR does not find their secondees here (the list stays on the appointment branch); they find them on the daily sheet. | `employees.columns.operatingBranch` «فرع التشغيل» / "Operating branch" |
| The daily sheet (`apps/web/src/modules/hr/attendance/pages/DailySheetPage.tsx:348`) | The branch filter matches the working branch (§6.2) and reads «فرع التشغيل», under a new key. `attendance.daily.branch` («الفرع») stays as the column header of the status-decisions page (`StatusDecisionsPage.tsx:176`, pinned in `status-decisions.spec.tsx:221`), which shows the appointment placement. | `attendance.daily.operatingBranch` «فرع التشغيل» / "Operating branch" |
| The attendance month pages (`EmployeeMonthPage.tsx:135`, `EmployeeAttendanceTab.tsx:112`, `MyAttendancePage.tsx:213`) | The header shows «فرع التشغيل» under the branch when seconded, from the period summary (§6.4). | `employees.columns.operatingBranch` |
| The history tab | For this action, the transfer and the rehire, a line under the action's name: «فرع التشغيل: فرع القاهرة ← فرع المعادي», with names from `useBranchNames` (closed branches included). `EmployeeActionDto` carries no payload, so a scheduled action shows the line once it applies. | `employees.history.change` «{{label}}: {{from}} ← {{to}}» / "{{label}}: {{from}} → {{to}}" |

## 11. Risks and limits

- **Events before the consumer.** Every `hr.employee.operatingBranchChanged` emitted between #937 and
  PR 2's deploy reached no consumer and is not kept: the relay marks a row dispatched whether or not
  anybody subscribes, and a dispatched row is deleted after 30 days (§5.4). Until PR 2, a secondment
  changes the screens only, and its days are computed and stamped against the appointment branch. PR 2's
  reconcile recomputes them from the records.
- **A lost event.** The outbox row is written after the employee's save, not in one transaction, so a
  crash between the two loses it; a failure to write it is logged and leaves the action applied. A
  handler that throws is not called again for that event, because `dispatchReliable` records it as
  handled first; that is why the handler only enqueues (§5.4). The nightly computation of the previous
  day (`hr.attendance.computeDaily`, `hr.module.ts:2595-2606`) corrects that one day; the rest waits for
  the manual repair (§5.4). Re-recording the change is no repair: it records and emits nothing.
- **A leave restamp that does not land** (PR 3). Leave's job is retried by the queue (§8). A job that
  fails every attempt, a lost event, or a request the old API files during PR 3's hand-over leaves
  that person's pending requests on the old stamp until their next operating-branch change. The repair
  is the deploy step run again under a new mark (`leave:operating-branch-restamp:v2`), the codebase's
  way to repeat a once-only step ("Another copy is another key", `go-live/working-hours-grants.ts:26-28`),
  so it is a code change and a deploy. It selects from the records, every pending request whose stamp
  differs from its person's working placement, so one run repairs them all. A job that fails every
  attempt is logged (`job failed`, `apps/api/src/infrastructure/queue/jobs.ts:270-271`); nothing flags
  an event lost in a crash or a request filed during the hand-over, so those wait until someone finds
  them.
- **The recompute window** never reaches a frozen month. A secondment back-dated into one leaves those
  days on the old branch, by design (O-7).
- **The backfill gap** (§4.3, accepted): for a person moved by a roster import before #937, the days
  between the import and the backfill belong to the earlier branch.
- **A row without `operatingBranchId`** (§4.1, accepted) is in no working-placement query until a boot
  fills it.
- **Between PR 2 and PR 3**, a seconded person's attendance follows the operating branch while leave,
  the crews and the armoury still follow the appointment branch. PR 3 restamps pending leave requests
  when it deploys (§8).
- **Visibility moves with the stamp**: A's HR stops seeing B's days of a seconded person (Q1, decided).
- **Department hours at B**: a person whose department B does not have works on B's branch pattern
  (Q2, decided).
- **O-9 is open.** §9 is built on the recommended answer; the other answer changes one condition.

## 12. Delivery plan

Three pull requests. #937 shipped the first, with the action and the event of the second, as the sample.
Each remaining one is shown to the owner as screenshots from a local run before it is merged.

**Shipped in #937.** Storage (§4.1), the history helper (§4.2), the boot backfill (§4.3), the action and
its dialog (§5.1), the event, emitted after the save with no consumer (§5.2), transfer, rehire and the
roster import keeping the field and history in step (§5.3), `operatingBranch` on
`EmployeePlacementDto` and `MyEmployeeSummaryDto` and the list's `operatingBranchId` filter, the
employee card and «ملفي», the list column and filter, the «فرع التعيين» labels, the history tab's «من ←
إلى» ("from ← to") line, and the transfer dialog's warning. After it, a secondment can be recorded and is
shown; nothing else follows it yet (§11).

- Files: API `employee.model.ts`, `employee.migration.ts`, `employee.import.ts`, `employee.repository.ts`
  (the list filter), `employee.service.ts`, `employee.mapper.ts`, `employee-placement.ts`,
  `employees/index.ts`, `employee-action.service.ts`, `action-fields.ts`, `hr/shared/operating-branch.ts`,
  `hr.seed.ts`; contracts `hr-employee.ts`, `hr-employee-actions.ts`, `events/catalog.ts`; web
  `EmploymentView.tsx`, `MyProfilePage.tsx`, `employee-columns.tsx`, `EmployeesListPage.tsx`,
  `ActionHistory.tsx`, `ActionsMenu.tsx`, `CareerDialogs.tsx`, `ExitRehireDialogs.tsx`, `hr/offline.ts`,
  `i18n.ts`; docs `docs/05-database/database-design.md`, this design, `CHANGELOG.md`. Not changed:
  `shared/department-at.ts`, `workforce-import/sync.ts`, `workforce-import/run.ts`.
- Tests: `hr/shared/operating-branch.spec.ts` (the appointment branch before any move, a move and the
  days before it, a move to where they already work, a back-dated move, a move that starts tomorrow,
  ending a secondment, Cairo dates); `apps/api/tests/integration/hr-employee-actions.spec.ts:487-669`
  (seconded and back, an inactive branch refused, a transfer ending a secondment, the backfill run once,
  its closing move, the roster import); `employee-placement.spec.ts`, `employee.mapper.spec.ts`,
  `my-summary.spec.ts`, `hr-employee-photo.spec.ts`; web `employee-columns.spec.tsx`,
  `allow-list.spec.ts` (`hr.mySummary` at 2), `offline-pages.spec.tsx`, `welcome.spec.tsx`,
  `MobilePunchCardView.spec.tsx`.

**Remaining.**

| PR | What | Behaviour after it |
|---|---|---|
| 2 | The consumer, its job and the reconcile at deploy (§5.4); the outbox nudge (§5.2); the stamps (§6.1); the working placement in the repository, its call sites and its source spec (§6.2); the per-day month, summary and export (§6.2); the API and DTO additions (§6.4); the reach check on decisions and regularizations (§6.5); attendance on op(D) and the working department (§7.1-7.3); status-officer coverage per day (§7.4); ADR-046 | Attendance follows the operating branch, day by day, for every change recorded since #937 |
| 3 | The directory seam, the crews and the armoury (§9); leave's Unit, snapshot, gate, its own subscription and the restamp at deploy (§8) | Leave and the crews follow it; the armoury too, on the recommended answer to O-9, pending his answer |

**ADR-046 (lands with PR 2).** A new ADR that supersedes the sentence of ADR-017 §3 "where they work
*now* is `branchId`, and only that moves" (`ADR-017-platform-identity-and-access-control.md:59-60`) for
`branchId`. ADR-017 is not edited. Its decision: "An employee has two branches. `branchId` is the
appointment branch: the file, pay and contracts follow it, and so does every scoped read of an employee
except the named working-placement reads below. The code keeps the prefix of the branch that hired the
employee, and nothing recomputes it (ADR-017 §3). `operatingBranchId` is where the employee works, with
a dated history, and attendance and its stamps (the day row's `branchId` included, in the payroll feed
and the events), the leave Unit and approval queue, and the crews follow it, through named
working-placement reads. ADR-041 decision 4's 'current placement' of a leave Unit is the working
placement." The armoury is left out: which branch's armoury arms a seconded person waits for the
owner's answer to O-9, and PR 3 records it (§9, §14). It is added to `docs/03-decisions/README.md`.

**Files, PR 2.** New files are marked (new).

- API, attendance: `attendance/operating-branch/operating-branch.consumer.ts` (new),
  `attendance/operating-branch/operating-branch.reconcile.ts` (new; each person's run starts at
  `firstUnfrozenDay`, or at their oldest day row when none is frozen, §5.4),
  `attendance/day-records/frozen-floor.ts` (new),
  `attendance/day-records/working-department.ts` (new), `attendance/decisions/decision-window.ts` (new),
  `attendance/operating-branch-guards.spec.ts` (new);
  `day-records/day-record.service.ts`, `day-inputs.ts`, `attendance-export.ts`, `attendance-report.ts`,
  `day-record.model.ts` (comment), `expectations.ts` (`ExpectationSubject`'s two fields renamed, §6.2),
  `index.ts` (exports `workingDepartments`); `punches/punch.service.ts`; `mobile/mobile-punch.service.ts`
  (the pattern and the punch, §7.1; the registration and the attempts, §6.1),
  `mobile/mobile-device.repository.ts`; `assignments/shift-assignment.service.ts`,
  `shift-assignment.repository.ts`, `shift-assignment.routes.ts`, `shift-assignment.controller.ts`;
  `enrollments/attendance-enrollment.service.ts`, `attendance-enrollment.routes.ts`,
  `attendance-enrollment.controller.ts`; `regularizations/regularization.service.ts`;
  `decisions/decision.service.ts`; `status-officers/members.ts`, `officer.service.ts`, `unsettled.ts`;
  `working-hours/working-hours.routes.ts` (the recompute query and the head count, §7.1).
- API, elsewhere: `employee-management/employees/employee.repository.ts` (the three methods and
  `workingScopeFilter`; `listAllForSheet` is deleted, its one caller, `day-record.service.ts:646`, moving
  to `listWorkingAt`, and the comment at `:94` names `listWorkingAt`),
  `employee-management/employees/working-placement.ts` (new: the clauses of §6.2 and the rule of §7.2),
  `employee-management/employees/index.ts` (exports them);
  `employee-action.service.ts` and `employee.import.ts` (the nudge; the import's header comment cites
  this design's §6 for what is §5.3); `shared/department-at.ts` (its header comment cites
  `employee-action.service.ts:593`, now `applyTransfer`; comment only, the rule is unchanged);
  `hr.module.ts` (the subscription and the job handler); `apps/api/src/server.ts` (starts the reconcile,
  §5.4).
- Contracts: `packages/contracts/src/modules/hr-attendance.ts` (`AttendanceEmployeeSummaryDto`,
  `AttendanceSheetRowDto`, `AttendanceEmployeeOptionDto`, the comment at `:1342`).
- Web, under `apps/web/src/modules/hr/attendance/`: `api/attendance-api.ts`, `pages/AssignmentsPage.tsx`,
  `pages/DeviceHealthPage.tsx`, `pages/DailySheetPage.tsx`, `pages/EmployeeMonthPage.tsx`,
  `pages/MyAttendancePage.tsx`, `components/EmployeeAttendanceTab.tsx`, `views/view-types.ts`,
  `views/EmployeeAttendanceView.tsx`, `components/EmployeePeriodView.tsx` (the decision dialog's row,
  `:352-370`, gains `employeeOperatingBranch: null`); and `apps/web/src/modules/hr/offline.ts`,
  `apps/web/src/platform/offline/allow-list.spec.ts`, `apps/web/src/platform/localization/i18n.ts`.
- Docs: `docs/03-decisions/ADR-046-operating-branch-beside-the-appointment-branch.md` (new),
  `docs/03-decisions/README.md`, `docs/12-planning/attendance-module-design.md` (D8, `:158-161`, `:516`),
  `docs/05-database/database-design.md` (`ix_operatingBranchId_status` also serves the sheet and the
  pickers; the day row's `branchId`; `listWorkingAt` for `listAllForSheet` at `:99` and `:618`), this
  design, `CHANGELOG.md`.
- Not changed: `attendance/attendance.migration.ts` (§6.1).

**Files, PR 3.**

- API: `apps/api/src/platform/directory/index.ts`, `apps/api/src/modules/hr/directory-seams.ts`,
  `employee.repository.ts` (`DIRECTORY_FIELDS`); `crew-requirements.service.ts`, `crew.service.ts`,
  `shipment.service.ts`, `atm/crew/crew-people.ts` (§2.2); `weapon.service.ts`;
  `leave-request.service.ts` (`unitOf`, `insertReserved`, `approveCoversEmployee`,
  `onOperatingBranchChanged`; the working department through `departmentCopiesFor` and
  `workingDepartmentOn` from `employee-management/employees`, PR 2's §7.2, no file of attendance's),
  `leave-request.repository.ts` (`restampPending`),
  `leave-management/leave-requests/operating-branch.consumer.ts` (new: leave's handler and its job),
  `leave-management/leave-requests/operating-branch-restamp.ts` (new); `hr.module.ts` (leave's
  subscription and its job handler); `apps/api/src/server.ts` (starts the restamp at deploy, §8).
- Docs: this design (§9 as built, and the owner's answer to O-9 under §1.4), `CHANGELOG.md`.

**Tests, PR 2.**

**How the tests deliver the event.** Under test, `enqueue` and `enqueueMany` run each handler inline and
awaited, and ignore the job options, `jobId` included (`apps/api/src/infrastructure/queue/jobs.ts:160-163`,
`:196-199`), while `nudgeOutboxRelay` does not await what it starts (`event-bus.ts:140-144`; the race
`hr-evaluation-batch.spec.ts:487-492` describes). So a spec that records a branch move replaces
`nudgeOutboxRelay` with a `vi.fn()` (`vi.mock` of `platform/kernel/event-bus` with `importOriginal`, as
`atm-standing-crew.spec.ts:60-63` mocks a module). The new spec then awaits `relayOutbox()` itself: the
dispatch, the subscription, the job and the backfill run's chunks all run inside that call, so the run
is finished when it returns. The one existing suite that records a branch move,
`hr-employee-actions.spec.ts` (`:487-669`), mocks the nudge the same way, so no consumer chain runs
unawaited beside its assertions and its clean-up; a write that moves no branch emits nothing and nudges
nothing. The reconcile and the restamp at deploy are skipped under test (§5.4, §8); their specs await
the exported run function.

- Unit, API: `attendance/day-records/working-department.spec.ts` (new: the own department at op(D);
  op(D)'s copy when seconded; none when op(D) has no copy or the department predates the catalog; a day
  before a transfer reads the old branch's copy); `attendance/decisions/decision-window.spec.ts` (new:
  one settings read per distinct op(D); a pair on either side of a move reads its own branch's window);
  `employee-management/employees/working-placement.spec.ts` (new: the department and section clauses;
  `workingDepartmentAt` and `workingDepartmentOn`);
  `attendance/operating-branch/operating-branch.consumer.spec.ts` (new: the handler enqueues one job and
  nothing else, with `jobId` and `context.eventId` the event id, the dedupe the inline queue cannot show);
  `attendance/operating-branch-guards.spec.ts` (new: the four rules of §6.2);
  `attendance/attendance-scope-guards.spec.ts:111-116` (now: both write paths stamp `employeeBranchId`
  through `operatingBranchOn(` with the punch's Cairo day, two matches of
  `/employeeBranchId:[^\n]*operatingBranchOn\(/`, and still never `employeeBranchId: device.branchId`);
  `attendance/enrollment-guards.spec.ts:177-179` (now: the import stamps the punch through
  `operatingBranchOn(` from the employee re-read in the cache fill, never from the mapping's
  `employeeBranchId`; the re-read stays once per enrolment, `:154-160`);
  `attendance/status-officers/members.spec.ts:44`, `:101` (the branch criterion moves to
  `operatingBranchId`), `:50-64` (the widening stays: its unit fixture gains `parentId`, and the
  department clause ORs one `{ operatingBranchId, departmentId: { $in } }` per expanded copy, Maadi's and
  Giza's; new: a group naming Maadi's copy has the clause for Giza's copy, so it covers a person working
  in Giza's, seconded from Maadi or not); new cases: a department criterion matches a seconded person
  through the copy at their operating branch and not where there is none; a section criterion never
  matches a seconded person; `coversDay` on either side of a move;
  `attendance/day-records/attendance-report.spec.ts` (the two branch columns, in order, with both
  headers); `attendance/day-records/sheet-order.spec.ts` (the row fixture, `:42-82`, gains
  `employeeOperatingBranch`); `attendance/mobile/mobile-punch.service.spec.ts` (the fixture, `:315-323`,
  gains a top-level `branchId`, which `operatingBranchOn` reads, and the `../day-records` mock,
  `:108-116`, gains `workingDepartments`; `:769` stays `BRANCH`, as the person has no move);
  `attendance/status-officers/unsettled.spec.ts` (the fixture, `:83-95`, gains a top-level `branchId`
  and `departmentId`, and its `../day-records` mock, `:29-39`, gains a `workingDepartments` stub beside
  the other database reads it stubs).
- Integration, API: a new `apps/api/tests/integration/hr-attendance-operating-branch.spec.ts`:
  - the consumer: a secondment dated this month recomputes from its date, and each day's `branchId` is
    op(D) on both sides of the move; a move back-dated into a frozen month leaves the frozen rows as they
    are and inserts no row into that month; one failing day is recorded on the run (`failedDays`) and
    the others are computed; the same event delivered twice starts one run: the test sets its outbox
    row back to `pending` and awaits `relayOutbox()` again, and `processed_events` turns the second
    dispatch away (`event-bus.ts:100-108`);
  - the restamp: the active phone and an assignment covering today take the stored `operatingBranchId`;
    an ended assignment and the enrolment do not; after a back-dated move older than a later one, the
    restamp is op(today), not the payload's `to`;
  - the new writes: a shift assignment made for a seconded person takes B
    (`shift-assignment.service.ts:108`); an enrolment made for them, and one re-pointed to them, take B
    (`attendance-enrollment.service.ts:106`, `:143-154`);
  - the reconcile: a move recorded before the consumer existed is recomputed once by the reconcile; a
    second run does nothing; it waits while a row lacks `operatingBranchId`; a day before a transfer, in an unfrozen
    month, whose row was written after the transfer and so carries the new branch (as
    `day-record.service.ts:1022` wrote it before PR 2), carries the old branch after the reconcile
    (§13);
  - visibility: a day, a decision and a regularization at B are visible to B's HR and not to A's; the
    month, summary and per-employee export give B's reader only the days at B and A's reader only the
    days at A; a department-scoped reader at B lists the person on the sheet, A's does not, and a
    section-scoped reader at either branch does not;
  - the reach check: A's HR is refused a decision and a direct regularization for a day at B; B's HR and
    an organization-wide grant pass;
  - the day: B's department hours and B's grace apply, and a punch on B's device raises no cross-branch
    flag; an imported punch's `employeeBranchId` is op(D) of its Cairo day across midnight; a manual
    punch's likewise; a regularization's punches carry its `branchId`;
  - status officers: B's group lists the person's days at B only and A's the days before the move; the
    save refuses a day the group does not cover; the decision window is op(D)'s;
  - a change to B's department hours recomputes the seconded person's days at B, and a change to A's
    hours recomputes their days at A, with A's hours (§7.1); the working-hours page counts them under
    B's copy and not A's;
  - the pickers find a secondee for B's reader and not for A's, and return no employee-file field;
  - the DTOs: the summary's `employeeBranch`, `employeeOperatingBranch` and `employeeJobTitle`; the sheet
    row's `branchId` and `employeeOperatingBranch`.
- `apps/api/tests/integration/hr-employee-actions.spec.ts`, added: a scheduled change applies on its
  date; a back-dated one; a change refused out of scope (O-4); a change created after a same-date
  scheduled transfer keeps the person seconded (O-3); a rehire into another branch records the
  `branchId` entry, the operating-branch move dated the hiring date (never after today) and its event;
  an outbox row for the action, the transfer, the rehire and the import; with the nudge mocked (above),
  it is called once after an action that moves the operating branch and once after an import row that
  moves the appointment branch, and not after an action that moves neither.
- `apps/api/tests/integration/hr-attendance-mobile-punch.spec.ts`, added, for a person seconded to B:
  the phone's registration (`:567`) and a refused attempt (`:1051`) carry B; a phone punch carries op(D)
  of its work date in both `branchIdAtPunch` and `employeeBranchId` (`:658-659`), and its day raises no
  cross-branch flag; the card's expected hours are B's.
- `apps/api/tests/integration/hr-attendance.spec.ts`, the export test (`:3022-3125`): the header
  `Branch` becomes `Appointment branch` and `Operating branch` follows it; a row has 21 cells, not 20
  (`:3082`); every cell index from 3 on moves up by one (`row[5]` becomes `row[6]`, and so on to
  `halfRow[19]`, which becomes `halfRow[20]`).
- `apps/api/tests/integration/hr-advisor-indexes.spec.ts`: the sheet's register test (`:321-365`) calls
  `listWorkingAt` where it called `listAllForSheet` (`:341-347`, and the header, `:23`), and moves from
  `ix_branchId_status` (`:362`) to `ix_operatingBranchId_status`; a new test reads a branch-scoped
  picker through `ix_operatingBranchId_status`. The pickers test (`:245`) and «التعيينات» ("appointments", the hired-employees page, `:284`) do not
  change.
- Integration fixtures that insert employees raw, the two that PR 2's code then reads:
  `hr-attendance-devices.spec.ts` (`mkEmployee`, `:46-58`, has only `employment.branchId`; it gains
  `branchId` and `operatingBranchId`, which the punch import now reads) and `hr-advisor-indexes.spec.ts`
  (`:112-131` gains `operatingBranchId`, which the register and picker tests query).
- Web: `apps/web/src/platform/offline/allow-list.spec.ts:326-330` (`hr.myAttendanceSummary` at 2, with
  its fixture and hash); `attendance/attendance-screens.spec.tsx` (the month header shows «فرع التشغيل»
  when seconded; the sheet filter's label; its row and summary fixtures, `:214-268`, gain the new
  fields); `attendance/view-model.spec.ts` (the row fixture, `:60-87`, gains `employeeOperatingBranch`);
  `apps/web/src/modules/hr/offline-pages.spec.tsx` (the summary fixture, `:67-89`, gains
  `employeeBranch`, `employeeOperatingBranch` and `employeeJobTitle`).

**Tests, PR 3.**

- The crews: `operations-crew-branches.spec.ts` and `operations-crew-pickers.spec.ts` (the pool and the
  save gate at the operating branch), `atm-crew-board.spec.ts` (the ATM board and the person facts), the
  shipment captain card; `operations-crew-armed.spec.ts`'s raw fixtures set `operatingBranchId`.
- The armoury, `security-weapon-custody.spec.ts`: B's clerk hands a weapon to a person seconded to B,
  and A's clerk is refused (O-9's recommended answer).
- Leave, `hr-leave.spec.ts`: a request is routed to B's chain with the working department; the Unit for
  a department B has no copy of (`departmentId` null, the catalog entry kept); the snapshot at filing
  (`sectionId` null for a seconded person); B's HR passes all five callers of `approveCoversEmployee`
  and A's does not; the event restamps a pending request and leaves a decided one (the nudge mocked and
  `relayOutbox()` awaited, as in PR 2); the restamp at deploy runs once, and a second run changes
  nothing.
- Leave's consumer, `leave-management/leave-requests/operating-branch.consumer.spec.ts` (new): the
  handler enqueues one job, with `jobId` and `context.eventId` the event id, and nothing else; a job
  whose restamp fails throws, so the queue retries it, and the next attempt restamps the request.
- The directory seam: `toDirectoryEmployee` fills `operatingBranchId` and falls back to `branchId`.

## 13. Out of scope, reported

- The transfer dialog's description says a transfer between branches changes the code's prefix
  (`employees.actions.transfer.codeHint`); since ADR-017 the code is frozen at hire. Not changed here.
- Charging cost to the operating branch: excluded by the approved split (§1.2).
- Re-homing role assignments when a person moves (O-5).
- A planned end date for a secondment (§3, alternative 1).
- The refused-attempts filter lists employees on the appointment branch (§6.2).
- Existing gaps, not caused by this design:
  - filing leave on someone's behalf loads the subject with no scope check
    (`leave-request.service.ts:316-322`, route `leave-request.routes.ts:75`);
  - department-scoped readers are not narrowed on the attendance collections (§6.1);
  - the manual punch has no check that the writer reaches the person
    (`attendance/punches/punch.controller.ts:25-28`);
  - decisions and direct regularizations load their subject with no scope (`decision.service.ts:91-105`,
    `regularization.service.ts:127-133`). PR 2 adds a branch reach check at create (§6.5); an `own`
    grant still passes it, as it passes the list.
- Fixed by this design, not left open: a recompute stamps a transferred person's past days with today's
  branch (`day-record.service.ts:1022` writes `employment.branchId`). PR 2 stamps op(D) from the history
  the backfill rebuilt from the transfer entries (§4.3, §6.1), its reconcile restamps the unfrozen days
  (§5.4), and a PR 2 test covers it (§12).

## 14. What is still to do

- O-9 was asked on 2026-12-20 (§1.4), and this design waits for the owner's answer. Record it under
  §1.4 when he replies. If it is "either branch", change §9 and the PR 3 armoury test as §9 says.
  ADR-046 does not name the armoury (§12), so no merged ADR changes; PR 3 records the rule either way.
- Build PR 2, then PR 3, each shown to him as screenshots from a local run before it is merged. PR 2's
  screenshots include the export's new «فرع التشغيل» column, because the export's column order is his
  acceptance test.
- O-3 to O-8 stand as defaults until he says otherwise.

## 15. Review

### Stages A to C (2026-12-20, v1 to v2)

- **Preset:** Full, first pass. Four reviewers: `egm-zoom-out` (stage A), `egm-comprehension` (stage B),
  `egm-design` and `egm-codebase-details` (stage C). Two read-only verifiers checked the merged findings
  and added three: the armoury, ADR-017 §3's wording, and the rehire's missing branch entry.
- **Findings:** 46 after merging, plus the verifiers' three. Their record was a working file of the
  session and was not kept, so they are summarised here by what changed, without their numbers (stage E,
  E46):
  - v1 stored the Unit on the request, reversing ADR-041 decision 4, with the wrong Unit shape; §8 keeps
    the Unit live and builds it from the working placement, with the real shape (§0).
  - v1 let readers match either branch; after Q1, one stamp per row (§6.1) and named people reads
    (§6.2). The leave gate loads the employee, not the request (§8).
  - The history: rebuilt from transfer entries and read through `departmentAt` (§4.2-4.3); the
    transfer, rehire and import write it and emit the event after the save (§5.2-5.3); a same-date order
    for a transfer and a change (§5.1); the roster import (§5.3); a derived, not stored, seconded flag.
  - Attendance: the precedence of expected hours and the working department (§7.2-7.3); the regularization
    punch stamp (§6.1); the call-site list replaced by an enforced rule (§7.1); a recompute that does not
    stop at a frozen day (§5.4).
  - The rest: defined terms (§0), alternatives (§3), risks (§11), files and tests per PR (§12), screens
    without a column chooser (§10), the suspended status (O-6), the fleet registry staying on the
    appointment branch (§9), the raw-fixture fallback (§4.1), the attendance figures payroll takes (§1.2).
  - None was dropped; eight were partly right and were fixed as corrected.
- **Escalated to the owner:** Q1 (who sees and acts) and Q2 (the working department). He answered both
  on 2026-12-20, as recommended (§1.3). v3 recorded his answers and the merged sample.

### Stages D and E (2026-12-20, v3 to v4)

- **Run:** stage D, `egm-zoom-out` (D1-D10); stage E, `egm-implementation-readiness` (E1-E20),
  `egm-codebase-details` (E21-E38) and `egm-style` (E39-E54); then one read-only verifier, which
  confirmed each finding against the code and merged the duplicates.
- **Findings:** 64; 18 are duplicates covered by the finding named; 46 were kept. Of the 46: 42 fixed,
  2 accepted with the limit stated, 1 declined in part, 1 escalated.
- **Escalated:** D8, the armoury, as O-9 (§1.4); §9 is written on the recommended answer and says what
  changes otherwise.
- **Accepted:** D9 (the backfill gap's effect on who sees a day, stated in §4.3; the reconcile does not
  correct import dates from the audit); E34 (a row the backfill has not reached is in no
  working-placement query until the next boot, §4.1).
- **Declined in part:** D7 asked for ADR-046 now. It lands with PR 2, the code it describes; its decision
  text is in §12.

| ID | Finding | Outcome |
|---|---|---|
| D1 | Events emitted before the consumer are dropped; §11's recovery was wrong | Fixed: the reconcile and the manual repair (§5.4), §11 |
| D2 | The per-person month, summary and export were not a call site | Fixed: §6.2, per-day filter by op(D), the source spec |
| D3 | Department and section scopes stayed on the appointment placement | Fixed: the working scope rule and signatures (§6.2) |
| D4 | Leave's restamp ran inside attendance's job | Fixed: leave's own subscription (§8) |
| D5 | Restamping enrolments moves A's device mappings | Fixed: enrolments are not restamped (§5.4) |
| D6 | §12 listed shipped work as future work | Fixed: "Shipped in #937" and "Remaining" (§12) |
| D7 | ADR-046 trails the code | Declined in part: lands with PR 2; text in §12 |
| D8 | The armoury's "either branch" was a default the owner had not seen | Escalated: O-9 (§1.4, §9) |
| D9 | The backfill gap's effect under Q1 A; the import's date is audited | Accepted, stated (§4.3) |
| D10 | Q1's wording and §8's leave rule differ | Fixed: dated clarification under §1.3 |
| E1 | The working-branch query had no scope semantics or signatures | Duplicate of D3 |
| E2 | The month, summary and export had no access design | Duplicate of D2 |
| E3 | PR 2's scope and files ignored #937 and missed files | Fixed: §12 file lists |
| E4 | The consumer's recompute was mis-pointed; no window floor | Fixed: the backfill run and `firstUnfrozenDay` (§5.4) |
| E5 | No catch-up for secondments before PR 2 | Duplicate of D1 |
| E6 | The restamp's value and back-dated windows were undecided | Fixed: stored `operatingBranchId`; window rule (§5.4) |
| E7 | Status-officer coverage across a secondment | Fixed: coverage per (employee, day) (§7.4) |
| E8 | The pickers had no endpoint, file or index | Fixed: two routes, `ix_operatingBranchId_status` (§6.2) |
| E9 | Who may write for B's days was not enforced | Fixed: reach check at create (§6.5); §13 |
| E10 | The API and DTO additions were unspecified | Fixed: §6.4 |
| E11 | The working department was defined on the current secondment | Fixed: per day, for everyone; `working-department.ts` (§7.2) |
| E12 | PR 3's leave restamps had no mechanics | Fixed: §8, §12 |
| E13 | PR 2's test plan was not specific | Fixed: §12 tests |
| E14 | Cited line numbers had drifted | Fixed where touched; symbols where lines move |
| E15 | The leave snapshot was worded two ways | Duplicate of D10 |
| E16 | The source guard was narrow and unnamed | Fixed: `operating-branch-guards.spec.ts`, four rules (§6.2) |
| E17 | ADR-046 was thin and "amended" ADR-017 | Fixed: supersedes, decision text, ADR-041 note, index (§12) |
| E18 | The regularization punch's value was not stated | Fixed: the regularization's `branchId`; no migration change (§6.1) |
| E19 | The summary roster is op(to), not op(D) | Fixed: §7.1 |
| E20 | The seam field's type was not given | Fixed: optional, projected, mapped (§9) |
| E21 | §12 read as if the sample had not merged | Duplicate of D6 |
| E22 | PR 1's file list did not match #937 | Fixed: §12 "Shipped in #937" |
| E23 | §2 contradicted the merged code | Fixed: §0, §2 |
| E24 | Stale lines in files #937 changed | Duplicate of E14 |
| E25 | §5.4 named the wrong path | Duplicate of E4 |
| E26 | Dropped events; failed handlers not retried | Duplicate of D1 |
| E27 | The offline shape pins were not in PR 2 | Fixed: §6.4, §12 |
| E28 | The department-hours recompute was missing | Fixed: working department (§7.1) |
| E29 | Department and section scopes; the matcher was not named | Duplicate of D3 |
| E30 | `approveCoversEmployee` has five callers | Fixed: all five, and their effect (§8) |
| E31 | The day row's `branchId` leaves the module | Fixed: contract, feed and events named (§6.1) |
| E32 | PR file boundaries had gaps | Duplicate of E3 |
| E33 | The test list was stale and claimed a rehire test | Fixed: tests split by PR; rehire test added to PR 2 (§12) |
| E34 | A failed backfill breaks §4.1's invariant | Accepted, stated (§4.1) |
| E35 | The seam field was undecided | Duplicate of E20 |
| E36 | ADR-046 "amends" ADR-017 | Duplicate of E17 |
| E37 | `nudgeOutboxRelay` is not called | Fixed: PR 2 adds it (§5.2) |
| E38 | Smaller citation errors | Fixed: §2.1, §2.2, §6.1, §7.1, §9; two code comments in PR 2 |
| E39 | §12 treated merged work as future work | Duplicate of D6 |
| E40 | The sample caveat left out the dropped events | Duplicate of D1 |
| E41 | The file lists contradicted the body | Duplicate of E22 and E3 |
| E42 | "Amends" against immutable ADRs | Duplicate of E17 |
| E43 | A §13 entry contradicted its heading | Fixed: moved to "Fixed by this design" (§13) |
| E44 | §14 listed what the owner had already answered | Fixed: §14 is what is still to do |
| E45 | PR 2's row used undefined labels | Fixed: section references (§12) |
| E46 | The review log's F-numbers could not be looked up | Fixed: dropped; stages A to C summarised by change |
| E47 | §15 was out of date | Fixed: this section |
| E48 | §15 repeated and seemed to contradict itself | Fixed: this section |
| E49 | A sentence repeated §5.3 | Fixed: dropped from §12 |
| E50 | «من ← إلى» had no gloss | Fixed: §12 |
| E51 | PR 3's behaviour left out the armoury | Fixed: §12 |
| E52 | Drifted and over-wide citations | Duplicate of E14 and E33 |
| E53 | A bare out-of-scope noun phrase | Fixed: §13 |
| E54 | A test item was not assigned to a PR | Duplicate of E33 |

- **Contested:** none. **Open:** O-9, with the owner.

### Stage E re-run (2026-12-20, v4 to v5)

- **Run:** stage E again, on v4: `egm-implementation-readiness` (IR-1 to IR-11), `egm-codebase-details`
  (CD-1 to CD-12) and `egm-style` on §12 to the end (ST-1 to ST-14); then one read-only verifier, which
  checked each finding against the code and merged the duplicates.
- **Findings:** 37; 9 are duplicates covered by the finding named; 1 was dropped under rule (c),
  because it reopens a finding settled above (E43); 27 were kept. Of the 27: 13 fixed, 14 declined as
  Nits.
- **Declined:** the 14 Nits are recorded below and not applied.

| ID | Finding | Outcome |
|---|---|---|
| IR-1 | The reconcile started at the move, so it could not restamp the days before a transfer | Fixed: the run starts at `firstUnfrozenDay`, or at the oldest day row when none is frozen (§5.4, §12); the test names the day (§12) |
| IR-2 | Two existing guard specs require the stamps PR 2 removes | Fixed: their new assertions (§12) |
| IR-3 | PR 2's lists left out the specs and fixtures its changes break | Fixed: every file with its change; `listAllForSheet` deleted (§12) |
| IR-4 | ADR-046's text named the armoury while O-9 is open | Fixed: left out of ADR-046, recorded with PR 3 (§12, §9, §14) |
| IR-5 | Leave's restamp ran inside its handler, which is never retried | Fixed: its own job with retries (§8), the repair (§11), the failure test (§12) |
| IR-6 | PR 3 named no function for the working department | Fixed: `working-placement.ts`, shared through the employees barrel (§7.2, §8, §12); `coversDay` takes attendance's batch resolver (§7.4) |
| IR-7 | A group's department and every branch's copy | Fixed: the expanded ids, each copy at its own branch (§6.2, §12) |
| IR-8 | How tests deliver the event; the unawaited nudge | Fixed: "How the tests deliver the event" (§12) |
| IR-9 | The PR 3 restamp started from `hr.seed.ts` | Duplicate of CD-3 |
| IR-10 | The pickers' query schema, `name` and route order | Declined (Nit) |
| IR-11 | Two PR 3 test items name no file; the captain card's label | Declined (Nit) |
| CD-1 | PR 2's file list left out files the DTO changes break | Duplicate of IR-3 |
| CD-2 | The new guard's rules 2 and 3 match lines the plan left alone | Fixed: `expectations.ts` (§6.2), the head count and the phone's pattern (§7.1, §7.2) |
| CD-3 | The reconcile and the leave restamp ran from `hr.seed.ts` | Fixed: started from `server.ts`, the API only; failure and retry stated; a request filed during the hand-over is a stated limit (§5.4, §8, §11, §12) |
| CD-4 | The consumer's tests had no way to deliver the event | Duplicate of IR-8 |
| CD-5 | Write sites PR 2 changes had no test | Fixed: the phone, new enrolments and assignments, the nudge, A's hours (§12) |
| CD-6 | The raw-fixture list named files that insert no employee raw | Declined (Nit); the PR 2 list was rewritten for IR-3 (§12) |
| CD-7 | Two PR 3 test items name no file | Duplicate of IR-11 |
| CD-8 | `listAllForSheet` is left with no production caller | Duplicate of IR-3 |
| CD-9 | The ADR index rows of ADR-017 and ADR-041 | Declined (Nit) |
| CD-10 | The pickers' query schema is not named | Duplicate of IR-10 |
| CD-11 | PR 3 does not say how leave reaches the working department | Duplicate of IR-6 |
| CD-12 | Each secondment shows as a backfill run with no starter | Declined (Nit) |
| ST-1 | ADR-046 said the code's origin and every data scope follow `branchId` | Fixed: its decision text (§12) |
| ST-2 | ADR-046 and PR 3's row treated O-9 as decided | Duplicate of IR-4 |
| ST-3 | §14 said to ask O-9, which was already asked | Fixed: §14 waits for his answer |
| ST-4 | §12's opening refers to an earlier split | Declined (Nit) |
| ST-5 | PR 2's "Behaviour after it" claims more than the reconcile does | Declined (Nit) |
| ST-6 | "for `branchId`" after the supersession is unclear | Declined (Nit) |
| ST-7 | The history line's gloss points the wrong way | Declined (Nit) |
| ST-8 | Two file-list notes name the defect, not the edit | Declined (Nit) |
| ST-9 | The screenshot rule and the export's reason are repeated | Declined (Nit) |
| ST-10 | The reconcile test says it "waits" | Declined (Nit) |
| ST-11 | A test item states no result | Declined (Nit) |
| ST-12 | Two PR 3 test items name no file | Duplicate of IR-11 |
| ST-13 | §13's heading sits above an item this design fixes | Dropped (c), reopens E43 |
| ST-14 | "fixed as corrected" is circular | Declined (Nit) |

- **Contested:** none. **Open:** O-9, with the owner.
