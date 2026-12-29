# Attendance — status officers: who settles a day nobody punched (P-ATT-SO)

**Status:**

- **Approved by the owner on 2026-12-13:** the six decisions in §1.2 and the plan whose defaults are in
  §1.3.
  - He described the feature and asked «قبل ما تبدأ قولى فهمت ولا لأ ؟ وهتنفذ ازاى ؟» ("before you
    start, tell me whether you understood and how you will build it").
  - He received the plan with six recommendations and answered «ok start with your recommendation».
  - In the same exchange he asked that each pull request be opened and merged once CI is green
    («untill open pr and merge when ci is green»).
- **Not yet confirmed by him:** the defaults in §1.4 and the design in §2–§10. They were reviewed by
  fresh-context reviewers (§11). §12 is what he is told.
- **Confirmed by him on 2026-12-14:** E-1, «مأمورية» counts as an attended day. Asked with the
  recommendation "yes" in the same message as the go-ahead to republish part 1's branch, he answered
  «تمام للأتنين» ("fine for both").
- **Changed by him on 2026-12-14, after PR 3:** officers are chosen from every employee, not only from
  employees with a login. He wrote that the picker «لا يظهر سوى الموظفين الذين لديهم حسابات فى السيستم ! لأ
  عايز كل الموظفين يظهروا» ("shows only the employees who have accounts in the system! No, I want every
  employee to show"), with «ليس لديه حساب مفعل» in red or «لديه حساب مفعل» in green beside each name, and
  «لما الشخص يفعل حسابه أو يتم إنشاء حساب ليه يبقى يظهرله عادى» ("when the person activates their
  account, or one is created for them, it shows for them as normal"). So a group names employees
  (`officerEmployeeIds`, §4.1), and an officer acts through the login linked to them (§0, §4.2).

- **Changed by him on 2026-12-23** ([reporting lines §4.7](reporting-lines-design.md), P-ORG-4 PR 5):
  - officers are job titles, not people: «عايز أحدد مسميات وظيفيه مش أشخاص» ("I want to name job titles,
    not people"). The people already named stay until removed, and no save adds one;
  - a group is an **exception**. Once the reporting lines are in use, an employee no group covers is
    settled by their manager on the org chart;
  - a group may cover its members' leave requests too (`coversLeave`), and the tab is called «مسؤولو
    المواقف والإجازات».

- **Added by him on 2026-12-29:** the outcome «أخرى» with a comment («فى تحديد موقف الموظفين عايز إمكانية إضافة
  أخري ومعاها Comment أو التعليق أو السبب», "in settling employees' days I want to be able to add 'Other',
  with a comment or reason"). §4.4 says what it is; its default is E-10.

His words are quoted from his messages in the Claude Code session of 2026-12-13. In this document «»
marks his words or Arabic interface text, and nothing else.

## 0. Terms

| Term | Meaning |
|---|---|
| **group** | «مجموعة». A named set of employees with one or more officers. Its members are chosen by a **filter**, plus an **include** list, minus an **exclude** list (§4.1). A group is **live** until it is deleted (soft delete), and **active** while its `isActive` switch is on. Only a live, active group selects anybody or gives anybody authority. |
| **officer** | «مسؤول المواقف» (the interface label; the managed role's name is «مسؤول مواقف الحضور», §4.2). An **employee** who holds a job title a live, active group names, or is named on one themselves, and who acts through the login linked to them (`user.employeeId`, ADR-017). A title means its holders **for the member in question**: those who work in the member's branch; with none there, all of them when they work in one branch; else nobody. They act only while that is an active employee login: the account is active and is linked to an employee whose status is `probation`, `active` or `onLeave`. A title's holder may have no login yet, or one that is switched off; they act from the moment it is active, with nobody saving the group again (§4.2). This is narrower than `EMPLOYED_STATUSES` (`packages/contracts/src/modules/hr-employee.ts`), which counts a `suspended` employee as employed; a suspension can keep the login (`disableLogin: false`), and such a person settles nobody's days. |
| **member** | An employee in one of `EMPLOYED_STATUSES` whom a live, active group selects **today**. Membership is computed when it is read and never stored. A new hire who matches is a member from the next request. An employee who moves to another branch is settled from then on by the new group's officers, including the days before the move. An employee who exits leaves every officer's list. |
| **day status** | The value of `AttendanceDayStatus` for one employee-day (`present`, `noRecord`, `onLeave`, …). §2 explains the stored status and the shown status. |
| **decision** | A row in `hr_attendance_day_decisions`: a person's judgement about one employee-day (§2). |
| **outcome** | What an officer records for an unsettled day: one of the seven in §4.4. Six are recorded as decisions, «إجازة» as a leave request. |
| **unsettled day** | A working day of a member with no punch and no outcome: the exact rule is in §4.3. In the owner's words: «مبصموش وملهومش موقف واضح عن سبب عدم بصمتهم» ("they did not punch and have no clear status for why"). |
| **direct window** | The days on which an officer's outcome takes effect at once: from `decisionApprovalAfterDays` days back up to today, both inclusive. The setting is `hr.attendance.decisionApprovalAfterDays`, default 7, resolved for the employee's branch. This is the existing rule for decisions (`apps/api/src/modules/hr/attendance/decisions/decision-rules.ts`, `landsPendingHr`). |
| **listing range** | The days the officer's page lists: from the first day of the previous calendar month (Cairo time) up to today. Days that payroll has frozen are excluded. |

All times and dates in this document are Cairo time (`Africa/Cairo`), as everywhere in attendance,
unless a cron expression says UTC.

## 1. The owner's request and the decisions

### 1.1 What the owner asked for

His message, split into sentences:

- «عايز صفحة لأفراد معينين يظهر فيها الأشخاص اللى غايبين مبصموش وملهومش تمام سواء راحة او بدل او اجازة»: a
  page, for particular people, listing who is absent: they did not punch and have no status, whether
  rest, «بدل» (substitute day) or leave.
- «ومديرهم او الشخص المسئول عن تحديد موقفهم هو اللى يقرر موقفهم»: their manager, or whoever is
  responsible for their status, decides it.
- «الصفحة دى هتظهر لكل شخص مسئول عن تحديد موقف عدد معين من الموظفين»: the page shows for each person
  responsible for a number of employees.
- «فعايز بقى فى الـ HR يبقى فى صفحة Configuration للصفحة دى .. هنسميها مثلاً مسئولين المواقف ومنها اقدر
  اختار مسئول مجموعة»: in HR, a configuration page called something like «مسئولين المواقف», where he
  chooses a group's officer.
- «وبعدين اقدر افلتر على مجموعة موظفين .. يكونوا تحته لو مبصموش وملهومش موقف واضح»: he filters a set of
  employees who fall under that officer whenever they did not punch and have no clear status.
- «وممكن عادى يكون فى اكتر من مسئول لنفس المجموعة»: a group may have more than one officer.
- «وطبعاً لما يتضاف شخص كمسئول مجموعة هو بس اللى يظهرله صفحة تحديد موقف موظفين»: only a person added
  as a group's officer sees the page «تحديد موقف موظفين».

### 1.2 The six decisions

Proposed as recommendations, approved together with «ok start with your recommendation».

| # | Decision | Why it was recommended |
|---|---|---|
| D-SO-1 | **The outcomes an officer can record:** <br>· «حاضر» (present): was at work but did not punch, with the times. <br>· «غياب بدون إذن» (unexcused absence): deducted. <br>· «راحة» (rest day): not deducted. <br>· «بدل» (substitute day): not deducted. <br>· «إجازة» (leave). <br>· «مأمورية» (mission). | The owner named rest, «بدل» and leave. Present and absent are the two answers HR already gives on the daily sheet. A mission is the usual reason an employee is away from the punch machine while working. |
| D-SO-2 | **«إجازة» is a real leave.** The officer chooses the leave type. It is deducted from the employee's balance as a leave approved by the officer. | A leave that does not touch the balance would let a day off be given twice. The officer is the person the owner made responsible for the day. |
| D-SO-3 | **«بدل» is a day off that is not deducted.** The officer writes which day it replaces. No «بدل» balance is kept yet. | Recording the replaced day now keeps the facts a later balance would need, without building that balance before the owner asks for it. |
| D-SO-4 | **A day nobody settles stays «لا يوجد تسجيل»**, as today. HR can see which groups have days left unsettled (§4.8). | Changing what an unsettled day costs the employee is not part of the request. |
| D-SO-5 | **Each officer gets a morning in-app notification** with the number of unsettled days waiting for them (§4.7). | A page nobody opens settles nothing. |
| D-SO-6 | **Editing «مسؤولو المواقف» is a new permission**, given at release to HR's attendance managers (§4.2). | Choosing who decides other people's attendance is a power of its own, not part of viewing attendance. |

D-SO-4 holds while `hr.attendance.countAbsence` is off, its default. With it on, the same day is
`absent` and deducted, which is that setting's purpose (§5).

### 1.3 Defaults from the approved plan

The plan the owner approved also said the following. They are recorded here because the design relies
on them.

- The configuration page is a tab «مسؤولو المواقف» in HR «الإعدادات», beside «ساعات العمل».
- A group has a name and one or more officers. Members are chosen by branch, department, section, job
  title and direct manager, and HR can add or exclude named employees. Membership is live: a new hire who
  matches joins.
- The officer's page is «تحديد موقف الموظفين». It shows only the members of the officer's groups, only
  unsettled days, with a date filter. «تحديد الموقف» opens a dialog: choose the outcome, write a
  mandatory reason, save.
- A settled day leaves the page for every officer of the group, and the record says who settled it.
- The existing rules stay: nobody settles their own day, and a day older than the window waits for HR.
- HR keeps deciding days from the daily sheet, as today.

### 1.4 Defaults the owner has not confirmed

Each default below is a business rule chosen by the author. §12 puts them to the owner. The last column
says what changing it later touches.

| # | Default | Why | A later change touches |
|---|---|---|---|
| E-1 | **«مأمورية» counts as an attended day for payroll** (`attendedDays` 1, worked minutes 0), like `checkedIn`. | The employee worked for the company that day. Counting it as nothing would take a per-attended-day allowance from someone who was working. | Payroll's `ATTENDED_STATUSES` (`attendance-quantities.ts`) and the period figures' copy of it (`period-figures.ts`), which `period-figures.spec.ts` pins equal; `attendanceBucket` and the daily sheet's present counter, which group `mission` with present; and `NOT_EXPECTED` in `period-figures.ts`. Payroll refuses to change its list once a month is frozen, because it would re-price paid payslips. So this must be settled before the first frozen month holds a mission. **Confirmed by the owner on 2026-12-14** («تمام للأتنين»). |
| E-2 | **An officer's outcome never replaces another outcome or a decision.** An officer is refused a day that already has one (§4.5 step 6). Two outcomes saved in the same instant both land, and the newer one is in force, as for two managers today; both are audited. HR and managers keep the existing rule, in which the newest decision wins, so HR can still overrule an officer. | Several officers can cover one employee (E-3). Without the re-check, the second of them would silently overwrite the first. HR keeping the last word is the approved «HR keeps deciding days from the daily sheet». | The step-6 re-check in §4.5. |
| E-3 | **One employee can be in several groups.** Any officer of any of those groups may settle the day. | Groups by department and groups by manager overlap. Refusing overlap would make HR design groups around the software. | The group save; nothing stored. |
| E-4 | **An officer must be a serving employee** (§0), which also refuses a suspended employee whose login was kept. Saving a group refuses anyone else. Every officer request checks again that the caller is an active employee login (§4.2). Since 2026-12-14 the save accepts an employee with no active account: the owner asked for every employee (Status). | A user with no employee record cannot be told apart from a service account, and an officer is accountable by name. | The two checks. |
| E-5 | **An officer may settle any unsettled day in the listing range, but «إجازة» only inside the direct window.** Inside the window every outcome takes effect at once. On an older day the decision outcomes wait for HR, as any decision does today; «إجازة» is not offered, and HR or the employee files that leave on the leave form (§4.5, §4.6). | This is the approved «a day older than the window waits for HR». Refusing older days would leave them visible to nobody. A leave filed on the normal route for an older day was refused by most leave types' backdate limit when this was decided. The owner took that limit out on 2026-12-23 (leave design L13), so the leave form takes an older day; what the officer is offered is unchanged. | The listing range. |
| E-6 | **People with no working hours set («لا يوجد جدول») are not listed.** The group card says how many members have none (§4.8, §4.9). | No hours means nobody expected them, so "did not punch" says nothing. HR closes that gap on «ساعات العمل». | The unsettled rule (§4.3). |
| E-7 | **«بدل» needs the date it replaces, and that date must differ from the day itself.** It is not checked against the calendar or any balance. | D-SO-3 says no balance yet. Checking that the replaced day was really worked would require that balance. | The outcome schema. |
| E-8 | **An officer's «إجازة» is final once recorded**, as any approved leave on a past day is today (§2). Early return refuses it, the leave for today that stays `active` until the nightly job included (§4.6 step 7). A wrong one is corrected by HR with the existing balance adjustment; the day stays a leave day. | Undoing it would need a reversal that payroll reads: the leave ledger is append-only, and payroll reads only its `consume` entries when a month is frozen. Building that is a change to leave and payroll, not to this feature. | The leave module and payroll's leave read, designed with them (§9). |
| E-9 | **The officer is offered only leave types that draw on a balance and do not change the employee's status**, besides the attachment and gender rules (§4.3). | D-SO-2 is a day off deducted from the balance. Types such as maternity or Hajj are limited per service and change the employee's status, which a one-day settlement must not trigger. | The leave-types filter. |
| E-10 | **«أخرى» counts as neither attended nor absent** (2026-12-29): nothing is deducted, no attended day is paid for, and the day is not one expected of the employee, as «راحة» and «بدل» are not. | The outcome is a sentence, and no sentence says how a day is priced. A day that should count is recorded as «حاضر» or «مأمورية», and one to be deducted as «غياب بدون إذن». | Payroll's `ATTENDED_STATUSES` or its `absentDays` (`attendance-quantities.ts`), the period figures' copy and `NOT_EXPECTED` (`period-figures.ts`), and `attendanceBucket`; before the first frozen month holds one, as for E-1. |

## 2. What exists today

All paths are from the repository root.

- **Day status.** `computeDay` stores one row per employee per date in `hr_attendance_days`
  (`apps/api/src/modules/hr/attendance/day-records/day-record.service.ts`), derived by `deriveDay`
  (`apps/api/src/modules/hr/attendance/day-records/derive-day.ts`). `deriveDay` checks, in this order:
  1. not employed;
  2. a leave request in a covering status (`approved`, `active`, `completed`: `COVERING_LEAVE_STATUSES`
     in `day-inputs.ts`) → `onLeave`;
  3. holiday → `holiday`;
  4. weekend → `weekend`, unless the person scanned on it (since 2026-12-28): then the steps below read it;
  5. a decision in force: `markAbsent` → `absent`; `markPresent` and `editTimes` replace the punches;
  6. no shift and no default pattern → `noSchedule`;
  7. expected but no punch → `pending` until the shift ends, then `absent` if
     `hr.attendance.countAbsence` is on, or `noRecord` when it is off (the default).
- **Stored status and shown status.** What a screen shows is not always the stored row.
  - The daily sheet, the employee page and the CSV combine the stored row with a live `deriveDay` from
    current inputs through `resolveDayStatus` (`resolve-display-status.ts`). A stored `pending`, `absent`
    or `dayOff` is re-derived; every other stored value, `noRecord` included, is shown as stored. A
    derived `absent` with no stored row, or with a legacy `dayOff`, is shown as `noRecord`.
  - A day can have no stored row. The nightly compute acts only in the Cairo hour that
    `hr.attendance.autoComputeHour` names (default 2) and does not catch up, so a deploy or crash in that
    hour leaves the previous day's no-shows without rows. The sheet still shows them, as «غائب».
  - The live inputs come from `loadDayInputs` (`day-records/day-inputs.ts`). It loads one date range in
    one batch, takes only `applied` decisions, and keeps only the types `markPresent`, `markAbsent` and
    `editTimes` (a runtime filter on a `string` field, so the compiler does not see it).
  - `displayStatusOf` (`packages/contracts/src/modules/hr-attendance.ts`) then renames a few values for
    display (`pending` → `notYetIn`, `weekend` → `dayOff`, …).
- **Decisions** (`apps/api/src/modules/hr/attendance/decisions/`).
  - Types: `markPresent`, `markAbsent`, `editTimes` and `revoke`. Every decision carries a mandatory
    reason. The model's `type` is a plain string; only the TypeScript type lists the values.
  - Statuses and how a row moves between them:
    - creating one stores it `applied`, or `pendingHr` when the day is older than the direct window;
    - HR decides a `pendingHr` row → `applied` or `rejected` (needs `attendance.decideApprove`, and
      nobody approves their own decision);
    - a revoke changes the original row (`applied` or `pendingHr`) to `revoked`, guarded by its version,
      **and** writes a new row of type `revoke` that points at it (`revokesId`).
  - Which decision is in force: the newest `applied` one for the day (`live-decision.ts`). Two deciders
    can both succeed; the later one silently wins.
  - Creating and revoking need `attendance.decide`, and nobody decides their own day (`decideProblem`,
    `revokeProblem`). Neither checks any data scope: `attendance.decide`'s scope bounds only the lists.
  - `decide` and `decideApprove` are deliberately separate keys, a separation of duty
    (`apps/api/src/modules/hr/hr.module.ts`).
  - Nothing limits a decision's `inAt` and `outAt` to the work date.
- **Frozen days.** Freezing a payroll run calls `dayRecordService.freezePeriod`, which computes every
  employee-day of the month and stamps `frozenAt` on each row. There is no unfreeze. A frozen day
  cannot be recomputed or decided (`dayProblem`).
- **Payroll** (`apps/api/src/modules/hr/payroll/compensation/attendance-quantities.ts`):
  - `attendedDays` counts `present`, `checkedIn`, `checkedOut`, `late`, `earlyLeave` and
    `lateAndEarly` (`ATTENDED_STATUSES`);
  - `absentDays` counts `absent`, and `leaveDays` counts `onLeave`;
  - every other status counts zero.
- **Leave** (`apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts`).
  - A request filed for someone else needs `leave.requestForOthers`. It starts at the approval chain
    when one is configured, else at the manager, else at HR (`leave-request.routing.ts`).
  - Since 2026-12-23 a past day is filed like any other, back to the hire date (leave design L13).
  - `submit` inserts the request in a pending status (`LEAVE_PENDING_STATUSES`; none covers a day),
    reserves the balance atomically (`leaveBalanceService.reserveForRequest`), then re-checks
    overlap. A row whose reservation throws is deleted, as no ledger entry exists yet. A
    row that loses the re-check releases its reservation, stays as `rejected` with the `cancelReason`
    "conflicting concurrent request", and the call answers 409.
  - Both overlap checks, `validate`'s and the re-check, count `LEAVE_BLOCKING_STATUSES` (the pending
    ones, `approved` and `active`) and, since 2026-12-23, `completed` up to an early return, so a day
    a leave already took cannot be filed again.
  - The team calendar (`findSpansInRange`) and the platform's leave seam (`isOnApprovedLeave`, which
    fleet's driver availability reads) also count `approved` and `active` only.
  - `submit` also chooses the route (`initialStatusFor`) and pins the approval chain on
    `pendingApproval`, emits `hr.leave.requested`, and notifies the pending approver
    (`notifyPendingApprover`).
  - When a past day is approved, the request becomes `active` and then `completed` at once. That emits
    `hr.leave.started`, which recomputes attendance.
  - **A completed leave cannot be undone today.** Cancel accepts only a pending request or an approved one
    that has not started. Early return accepts only an `active` one, and attendance ignores its
    `actualReturnDate`. The balance adjustment never touches the request.
  - The balance ledger is append-only. When a payroll month is frozen, payroll reads the ledger's
    `consume` entries only (`apps/api/src/modules/hr/payroll/runs/leave-facts.port.ts`).
  - A leave type has no field that hides it from employee self-service. Attendance screens show «في
    إجازة» without the type.
- **Rest days** are the company weekend only (`hr.leave` weekend days, default Friday and Saturday).
  «بدل» and «مأمورية» exist nowhere in HR. `dayOff` («يوم راحة») is a legacy status nothing derives any
  more.
- **Who sees a page** is decided by permission keys alone (`apps/api/src/platform/me/effective-applications.ts`).
  The one feature where being on a list opens a page is Compliance folders.
  - The module grants a managed role at `own` scope when a person is first listed and takes it back
    when they are on no list (`apps/api/src/modules/compliance/folders/reader-role.ts`).
  - The boot reconciles every grant.
- **Employee sets by filter**: an announcement's filter is an AND across criteria of ORs within one
  (`apps/api/src/modules/hr/announcements/audience-criteria.ts`). A department chosen in one branch is
  widened to the same company department in every branch by `expandOrgUnitSelection`
  (`packages/contracts/src/platform/org-unit-groups.ts`).

## 3. Shape of the solution

Five pieces, each a pull request (§10):

1. **Groups.** HR defines groups on a new settings tab.
2. **Outcomes.** Three new decision types and two new day statuses, so a day can say «راحة», «بدل» and
   «مأمورية» on every screen and in payroll.
3. **The officer API.** Being named on a group grants a managed role. The officer reads the unsettled
   days of their members and records one of the five decision outcomes.
4. **The leave path.** A new leave method records «إجازة» as a leave approved by the officer.
5. **The officer's page and the reminder.** A morning notification tells each officer how many days
   are waiting.

The manager and HR decision endpoints accept the same inputs and apply the same rules as today. Their
internals change in two places: `decisionService.create` is split so the officer path can reuse its
write (§4.5), and the daily sheet and the decision lists learn the new types and statuses (§4.4).
Officers do not need `attendance.decide` and do not get it.

### 3.1 Alternatives considered

| Choice | Alternative | Why it was not taken |
|---|---|---|
| A group collection and a managed role decide whose days an officer settles. | Give each officer a scoped grant of `attendance.decide`, written by the groups page as a delegated grant. | `attendance.decide`'s scope bounds only the lists; creating a decision checks no scope (`decision.service.ts`), so a scoped grant would not confine the officer. A scope can name branches and departments, but not a direct manager, a job title or named employees, which the owner asked for. Closing the scope gap for all deciders is out of scope (§9). |
| Membership is computed when read. | Store a member list on each group and refresh it. | The approved plan says a new hire who matches joins. A stored list goes stale on every hire, transfer and exit, and needs a job to refresh it. The group's audit history records what the rule was at any time. |
| «راحة», «بدل» and «مأمورية» are decisions. | A separate "status" record beside decisions. | Decisions are already an input to every recompute, the payroll freeze, HR's decisions list, the audit and the old-day queue. A separate record would need all of that again. |
| «بدل» is a new day status. | A leave type with no balance and no deduction. | Attendance screens show any leave as «في إجازة» without the type, and nothing hides a leave type from employee self-service (§2), so employees could request «بدل» themselves. The owner listed «بدل» and «إجازة» as different answers. If a «بدل» balance is added later, the stored `substituteFor` dates are its input. |
| «مأمورية» is a new day status. | Reuse `dayOff`. | A mission is a working day (E-1); `dayOff` is not. |
| The officer's «إجازة» is approved by the officer. | File it on the employee's behalf into the normal approval chain. | D-SO-2. It is offered only inside the direct window (E-5). |
| Two officers on one day are kept apart by the step-6 re-check. | A claims collection with a unique index per employee-day. | Once an outcome is committed, the re-check refuses the next one. Only two writes in the same instant get past it, and each pair ends in a state the system already accepts: two decisions (the newest is in force), a leave and a decision (leave wins in `deriveDay`), or two leaves (`submit`'s insert-then-recheck refuses one). A claim would add a collection, compensating deletes and staleness rules to save that instant. |

## 4. Design

### 4.1 Groups

**Collection** `hr_attendance_status_officer_groups`, with the platform's base fields (`baseFields`:
audit stamps and soft delete) and optimistic concurrency on the version:

| Field | Type | Rule |
|---|---|---|
| `name` | string | 2–120 characters. Unique among live groups, compared after `foldOrgUnitName` (spacing and Arabic letter variants folded). |
| `nameKey` | string | The folded name, for the unique index. |
| `officerJobTitleIds` | ObjectId[] | Up to 20 job titles of the catalogue. A save may not add the one the caller holds (§4.2). Absent on a group from before titles, which reads as none; absent on an edit, it stays as it is. |
| `coversLeave` | boolean | «تشمل طلبات الإجازة»: the group's officers decide its members' leave instead of their manager. Absent reads as false, so nothing changed by itself; a new group starts ticked in the editor. Absent on an edit, it stays as it is. |
| `officerEmployeeIds` | ObjectId[] | The people named before there were titles, up to 20 employee ids, distinct, each a serving employee (§0) at save time (E-4), with or without a login. A save keeps or removes them and adds none (`STATUS_OFFICER_PERSON_NOT_ALLOWED`). A group has at least one title or one of them. Until 2026-12-14 this was `officerUserIds`, user ids; `officer-migration.ts` moves an old group at boot to the employees its logins belong to, drops a login that is nobody's employee (with a log line), and drops the old index. |
| `filter.branchIds` | ObjectId[] | Branches. |
| `filter.departmentIds` | ObjectId[] | Department rows. Widened when read to the same company department in every branch. |
| `filter.sectionIds` | ObjectId[] | Section rows. Widened the same way. |
| `filter.jobTitleIds` | ObjectId[] | Job titles. |
| `filter.managerIds` | ObjectId[] | Direct managers, as user ids. Who answers to them is the reporting lines' to say (`ReportingRoutes.managedBy`). |
| `includeEmployeeIds` | ObjectId[] | Named employees, added whatever the filter says. At most 500. |
| `excludeEmployeeIds` | ObjectId[] | Named employees, removed whatever the filter or the include list says. At most 500. |
| `isActive` | boolean | An inactive group selects nobody and gives nobody authority. |

Each criterion holds at most 200 ids. One index of its own: a unique partial one on `nameKey` among live
rows. There is none for "my groups": who holds a title is not on the group, so every reader takes all the
active groups, a handful.

**Membership.** Members are `(F ∪ I) − X`, where F is the employees the filter selects, I is the include
list and X is the exclude list. Only employees in `EMPLOYED_STATUSES` are members, whichever list names
them. Within F, the criteria are ANDed and the values of one criterion ORed, as in an announcement
filter.

- **A filter with no criterion selects nobody, not everybody.** A group is then its include list alone.
  The contract refuses a group whose filter is empty and whose include list is empty.
- A company-wide group is written by ticking every branch. That is visible on the page; an empty filter
  meaning "everyone" is not.

`members.ts` builds one query for a group and runs it with no caller scope, because membership is the
group's rule, not the reader's grant:

1. load the unit catalog once (`loadUnitCatalog`), and widen the department and section ids with
   `expandOrgUnitSelection`;
2. `filterQuery` turns the filter into a query, or into nothing when it has no criterion;
3. `memberQuery` ORs it with the include list, removes the exclude list, and requires an employed
   status.

`membersOf(group)` runs that query, and `memberIdsOf(group)` reads its ids alone.

**Who settles an employee's days** is one pure rule, `settlers.ts`: the able officers of the active
groups that cover them, other than themselves; with none, whoever decides their requests on the org
chart while the reporting lines are in use; else nobody. `settlers.load.ts` reads the groups, their
members, the people and the lines once. The officer's list, the write check, the grants (§4.2), the
morning count (§4.7) and the leave cover all ask it, so they cannot disagree.

**Endpoints**, under `/hr/attendance/status-officers`, all behind `attendance.manageStatusOfficers` at
organization scope (§6):

| Method and path | Does |
|---|---|
| `GET /groups` | Lists every live group, with the officers' and managers' names, the named employees, the member count and, from PR 3, the unsettled and no-working-hours counts (§4.8). |
| `GET /groups/:id` | One group. |
| `POST /groups` | Creates a group. |
| `PATCH /groups/:id` | Replaces a group's fields, with `version`; a stale version answers 409. |
| `DELETE /groups/:id` | Soft-deletes a group. |
| `POST /groups/preview` | Takes a draft's filter and lists; returns the member count and the first 20 members, so the editor shows who it selects before saving. |
| `GET /officer-titles` | Every active job title of the catalogue with who holds it now: how many, how many of them can act, and the first five by name, each with the branch they work in, whether their account is active (`hasActiveAccount`) and whether they are serving. The officers picker uses it; a group's `officerJobTitles` carry the same facts, a title stopped since included, and its `officers` the same of each person named before. |
| `GET /people?search=` | Searches active employee logins of serving employees (§0) by name or username: user id, name, username, job title (`jobTitle`, the title on the employee file the login is linked to; null when there is none) and whether the login is active. The managers picker uses it; a group's `managers` carry the same facts. |
| `GET /employees?search=` | Searches employed staff company-wide by name or code: id, code, name and job title (`jobTitle`; null when none is on file). The include and exclude pickers use it; a group's `includeEmployees` and `excludeEmployees`, and the preview's sample, carry the same facts. The employee register's own search would need `employee.view` at the holder's own scope, which a holder of the settings key need not have. |
| `GET /job-holdings` | Lists, once each, every branch, department, section and job title that employed people hold together, company-wide (`StatusOfficerJobHoldingDto`), read off the fields the membership query selects on. The settings page reads it with its other option lists, so a branch's job list in the editor includes the jobs held there (§4.9). |

Every write is audited under entity `hr/attendanceStatusOfficerGroup` with a diff of the fields.

### 4.2 Permissions, and who sees what

Two new keys, declared in `hr.module.ts`:

| Key | Page | Route | Opens | Arrives in |
|---|---|---|---|---|
| `attendance.manageStatusOfficers` («إدارة مسؤولي المواقف والإجازات» / "Manage status and leave officers") | `hr.status-officers` | `/hr-settings/status-officers` | The settings tab. | PR 1 |
| `attendance.decideAsStatusOfficer` («تحديد موقف الموظفين» / "Set employees' status") | `hr.attendance-status-decisions` | `/attendance/status-decisions` | The officer API, and from PR 5 the page and its sidebar row. | PR 3 (the key, with no page); PR 5 (the page) |

The officer key arrives before its page. PR 3 declares it in a block of its own with no page, and PR 5
declares the page with its route and passes the page id to that block. A page declared with no route and
no screen would fail the page registry check, and `page-registry.spec.ts` already has keys that stay
unrouted until their screen ships.

**The officer key is meant to come only from the module.** It is the only key of a managed role,
`hr-status-officer` («مسؤول مواقف الحضور» / "Attendance status officer"), which the module grants and
takes back, as Compliance does for its reader. An administrator can still edit the role on the roles
screen; the boot restores its single key. `officer-role.ts` provides:

- `syncOfficerGrants()`: works out everybody the rule of §4.1 names for somebody's days, plus every able
  person a group names one by one, and compares their logins with who holds the module's grant. Whoever
  is missing gets the role at `own` scope; whoever should not have it loses the module's `own` grant, and
  only that one. A removal is checked again against a fresh reading, against a racing write. It never
  throws: the write it follows has happened, and the boot repairs what it missed.
- **The whole set, every time.** One line on the chart, one transfer or one hire changes who settles days
  for people it does not name, so there is no list of the logins a change touched. Runs are coalesced:
  one at a time, and at most one waiting, each caller answered by a run that began after they asked.
- It runs after every group write, and on the events that can change the answer (`hr.module.ts`): an
  applied personnel action, a hire, an uploaded roster (`hr.employee.rosterApplied`, once for the file),
  people given back to the org chart (`hr.employee.managerLinesChanged`),
  an account switched off, on or activated for the first time, a login linked or unlinked, a job or a
  unit changed on the org chart, and the lines' switch. `hr.employee.actionApplied` and not
  `hr.employee.statusChanged`: that one is emitted before the employee is saved and before the login is
  reactivated, and in-process handlers start on the next microtask, so they would read the old status.
- It runs at boot from the HR seed, only once `officer-migration.ts` has left no group naming logins: it
  reads the employee lists, so it would take the key from everyone only an unmoved group names. Skipped,
  it is a warning in the log and runs at the next boot that finishes the move; a group not moved yet reads
  as naming nobody.
- The serving check (§0) is `servingEmployeeOf(userId)` in `people.ts`, the employee a login acts for now,
  asked on every officer request.

**The key opens the page; the rule of §4.1 decides what is on it.** Every officer request checks again
that the caller is an active employee login (§0, reading the employee's status, not only the login's), and
asks the rule whose days are theirs. It never relies on the key's scope. A grant left behind (an
employee suspended since the last sync, with the login kept) therefore shows an empty page and refuses
every write.

**Nobody appoints themselves.** A group save that adds the job title the caller holds is refused
(`STATUS_OFFICER_SELF_APPOINTMENT`), and so is one that ticks `coversLeave` on a group whose officer the
caller already is. Another holder of the settings key must do it. Without this rule,
the settings key alone would let its holder decide attendance and approve leave, which the separation of
`attendance.decide` and `attendance.decideApprove` exists to prevent.

- The rule compares with the stored group: a holder whom another holder named can still rename,
  re-filter or deactivate that group.
- Two holders can still name each other. The rule is a deterrent that the audit of every group change
  backs, not a separation of duty. So is a holder who deletes or narrows a group whose members the org
  chart puts under them: they answer for those members again, by a line somebody else set.

**Who holds the settings key at release.** A new key is held by nobody. D-SO-6 gives it to HR's
attendance managers, read as "whoever already clears the old-day decision queue": every role and
delegated grant holding `attendance.decideApprove` is given `attendance.manageStatusOfficers` once.

- This is a new power by the owner's decision, not a split of an old one: a holder of
  `decideApprove` cannot record decisions, but can now name others who do.
- It follows the go-live pattern of `apps/api/src/modules/hr/go-live/working-hours-grants.ts`:
  `rbacService.grantAlongside` with the run key `go-live:hr-status-officer-grants:v1`, run by the API
  process only, in one transaction. Roles derived from HR roles are included (`includeDerivedHrRoles`,
  as `applicant-return-grants.ts` does).
- The key reaches each holder at the scope of the grant it was copied into. A holder whose grant is
  narrower than the organization sees the tab and is refused with a message saying an organization-wide
  grant is needed (§6).
- `super-admin` needs nothing: the boot syncs it to the whole permission catalog.
- From then on the key is given and taken on the roles screen like any other.

### 4.3 The unsettled days

For a member M and a date D in the listing range, the day is **unsettled** when all of these hold:

1. the day status a screen shows, `resolveDayStatus(stored, derived)` with `derived` from live inputs
   (§2), is `noRecord` or `absent`;
2. no decision for (M, D) other than a `revoke` is `applied` or `pendingHr` (a revoke is stored as a new
   row with status `applied`, so without the exception HR's revoke would keep the day settled, against
   "Undoing an outcome" in §4.5);
3. no leave request of M covering D is in a pending status (`LEAVE_PENDING_STATUSES`: `pendingManager`,
   `pendingHr`, `pendingApproval`);
4. D is not frozen.

M is anybody employed, for whoever the rule of §4.1 names: a group's officers, or the manager on the
org chart. On top of that, a reader never sees their own days: an officer who is also a member of their own group
does not get their own rows (nobody settles their own day). The counts in §4.7 and §4.8 follow the same
rule for each officer; the per-group count shown to HR includes every member.

Why this set:

- `noRecord` is what an expected no-show becomes after the shift ends with `countAbsence` off; `absent`
  is the same day with it on.
- Leave, holiday, weekend, `noSchedule` (E-6), `pending` (the shift is not over) and every status with a
  punch are left out.
- **While working times are off** (`hr.attendance.workingTimesEnabled`, off since 2026-12-23,
  [attendance design §19](attendance-module-design.md)) nobody has a shift to end: a no-scan day is
  `pending` until Cairo midnight and is listed from then, so today is never in the list. Nobody reads
  `noSchedule`, so no member is left out for having no hours (E-6) and the group card's count of them
  is 0. The page shows no expected hours.
- An `absent` that a manager decided is left out by rule 2, and so is a day waiting in HR's queue.
- A day with a leave waiting for approval already has an answer on its way (rule 3).

**One function** computes the set for every reader, in `status-officers/unsettled.ts`:

```ts
unsettledDays(
  members: readonly EmployeeDoc[],
  range: { from: Date; to: Date },
  options: { now?: Date; noWorkingHoursOn?: Date } = {},
): Promise<{
  days: { employee: EmployeeDoc; workDate: Date; status: 'noRecord' | 'absent';
          expectation: ResolvedExpectation | null }[];
  noWorkingHours: Set<string>; // employee ids
}>
```

It takes employee documents, not ids, because the live inputs need them (`loadDayInputs(employees, from,
to)`, `employedOn(employee, date)` and `resolvePlacements` all read the document). The officer's page, the
HR counts and the reminder all call it; each caller drops the reader's own employee and applies its
search and group filter to `members` before the call.

1. **Pairs.** Every (member, date) in the range on which `employedOn` holds. No I/O.
2. **Stored rows.** One indexed read of `hr_attendance_days` (`ux_employee_workDate`) for the members and
   the range, projected to `employeeId`, `workDate`, `status` and `frozenAt`. A pair is dropped when its
   row is frozen or its status is anything but `pending`, `absent`, `dayOff` or `noRecord`. A pair with
   no row stays, so a day the nightly compute missed is still found. A frozen day always has a row,
   because freezing computes every employee-day of the month (§2).
3. **Rules 2 and 3**, before the live check, because both are cheap indexed reads and shrink what the
   live check loads:
   - decisions `{employeeId in, workDate in the candidate dates, status in [applied, pendingHr], type:
     {$ne: 'revoke'}, isDeleted: false}`;
   - leave requests `{employeeId in, status in LEAVE_PENDING_STATUSES, startDate <= to, endDate >=
     from}`.
4. **Live check**, in tiers, all with one `now`:
   - today's candidates, in one `loadDayInputs` call;
   - each past date with more than 200 candidates (a missed nightly compute), in a call of its own;
   - every other past candidate, in one call over their employees and their earliest to latest date.

   Then `deriveDay` and `resolveDayStatus` per candidate, keeping `noRecord` and `absent`. This is the
   resolution the daily sheet uses, so the page and the sheet cannot disagree about a day. It sees what
   arrived since the nightly compute only where the sheet does too: `resolveDayStatus` re-derives a
   stored `pending`, `absent` or `dayOff` (and a pair with no row), and shows a stored `noRecord` as
   stored. The write path (§4.5) re-checks through the same function, so it reads the same answer.
5. **No working hours.** When `noWorkingHoursOn` is given, `noWorkingHours` holds the employed members for
   whom `expectationsForDate(subjects, noWorkingHoursOn)` is null (E-6). This is not a count of
   `noSchedule` days: `deriveDay` returns weekend, holiday and leave before it reaches `noSchedule`, and
   with a punch it returns a punch status even with no shift.

**Cost.** The company has about 1,755 employees, about 1,300 in the largest branch (comments in
`day-record.service.ts`). One officer of a company-wide group reads:

- one projected read over at most 1,755 members × about 60 days;
- two indexed reads for rules 2 and 3;
- the live check. Today's batch is the daily sheet's own load for one day. The past batch covers the
  no-punch days the nightly compute left as `absent` or `noRecord`, typically a small share of members.
  `loadDayInputs` reads punches by employee ids over the whole date span, so the tiers keep one dense
  day (a missed nightly compute, which leaves every member's day without a row) from making the sparse
  batch load every member's punches for 60 days. A missed day costs the sheet's load for that day.

The HR list and the reminder call the function once over the union of all live, active groups' members
and split the result by group and by officer. They do not call it per group.

**Read path.** Under `attendance.decideAsStatusOfficer`, behind `authenticate` and `authorize` with no
organization-scope check (the groups decide, not the key's scope). The routes are a second router mounted
on `/hr/attendance/status-officers` after the groups router, as `/hr/payroll/runs` mounts several; the
groups router guards each of its routes, so the officer paths fall through to it.

- `GET /hr/attendance/status-officers/my-groups` returns a plain array of the reader's live, active
  groups, `StatusOfficerMyGroupDto { id, name, memberCount }`, for the page's group filter.
- `GET /hr/attendance/status-officers/my-days` takes `ListStatusOfficerDaysQuerySchema`:
  `from` and `to` (optional dates), `groupId` (optional, one or more object ids through `listQuery`,
  as every list filter in the attendance contracts takes several values), `search` (1–100 characters, matched
  on employee code and name), `page` (default 1) and `pageSize` (default 25, at most 100). It has no sort
  parameter: the order is fixed, date newest first, then employee code.
  - `from` and `to` are clamped to the listing range, `statusOfficerListingFrom(today)` (a new contracts
    helper: the first day of the previous Cairo month) to today. They are never refused; `from` after
    `to` gives an empty page.
  - A `groupId` that is not one of the reader's live, active groups is refused (403
    `STATUS_OFFICER_GROUP_NOT_YOURS`). With several ids, a member of any of them is listed.
  - A reader who is not a serving employee login (§0) gets an empty page.
  - Each row is a `StatusOfficerDayDto`: `employeeId`, `employeeCode`, `employeeName` (the plain Arabic
    name the attendance screens use), `employeeBranch`, `employeeDepartment`, `employeeSection` and
    `employeeJobTitle` (localized names from `resolvePlacements`, or null), `date` (`YYYY-MM-DD`),
    `status` (`noRecord` or `absent`), `expectedStartAt` and `expectedEndAt` (ISO strings or null), and
    `landsPendingHr` (the date is outside the direct window, so the outcome will wait for HR). The window
    is resolved once per branch in the request.
- `GET /hr/attendance/status-officers/my-days/:employeeId/leave-types?date=` (PR 4) lists the leave types
  the dialog may offer for that employee and date: active, drawing on a balance
  (`leaveTypeService.resolveBalanceTypeId` is not null), not changing the employee's status
  (`affectsEmployeeStatus` false), no attachment required, and matching the employee's gender (E-9).
  The filtering happens on the server, so the officer is never sent the gender. It runs the first three
  checks of §4.5 with their refusals, so it refuses an employee the reader does not cover, and answers
  an empty list for a date outside the direct window (E-5), in the future or before the listing range.

### 4.4 The outcomes

| Outcome | Recorded as | Day status | Payroll |
|---|---|---|---|
| «حاضر» (present) | decision `markPresent` with `inAt`, optional `outAt` | derived from the times (`checkedIn`, `present`, `late`, …) | attended |
| «غياب بدون إذن» (unexcused absence) | decision `markAbsent` | `absent` | absent (deducted) |
| «راحة» (rest day) | **new** decision `markRest` | `dayOff` («يوم راحة») | none |
| «بدل» (substitute day) | **new** decision `markSubstitute` with **new** field `substituteFor` (a date) | **new** `substituteDay` («بدل») | none |
| «مأمورية» (mission) | **new** decision `markMission` | **new** `mission` («مأمورية») | attended (E-1) |
| «إجازة» (leave) | a leave request (§4.6) | `onLeave` | leave |
| «أخرى» (other) | **new** decision `markOther`, whose reason is the comment | **new** `other` («أخرى») | none (E-10) |

**Derivation.** The decision step of `deriveDay` (step 5 in §2) gains four branches beside
`markAbsent`. Each returns at once with the `overriddenByManager` flag and zero times, as `markAbsent`
does. They sit after leave, holiday and weekend, so a decision never overrides those. (A weekend the
person scanned on is a day at work since 2026-12-28, and a decision answers for it as for any other.)

**«أخرى»** (2026-12-29) says nothing by itself, so its reason is what the day was, and the field is
named «التعليق أو السبب» once it is chosen:

- The comment shows beside the status wherever HR reads the day: the daily sheet, the employee's record,
  the PDF reports and the notes column of the CSV. It travels as `comment` on `AttendanceSheetRowDto` and
  `AttendanceEmployeeDayDto`, read live from the decision in force, and null on every other day.
- The employee reads «أخرى» without the comment: the server sends `comment: null` on `/me/period`, and
  on the daily sheet and the employee period read with an `own` scope.
- Everywhere else it goes where `substituteDay` goes: `notScheduled`, `NOT_EXPECTED`, in no payroll group,
  a neutral tone. On the daily sheet it has a counter of its own, so the comments can be found.
- It is the officer's alone: `CreateAttendanceDecisionSchema` does not take `markOther`. HR approves,
  reads and revokes it as any other.

**Why `dayOff` for «راحة»**, not a new status:

- It is already the label «يوم راحة» everywhere.
- It is already payroll-neutral, in the daily sheet's off-day counter, and counted as not scheduled by
  operations (`attendanceBucket` → `notScheduled`).
- The weekend shows with the same words; the `overriddenByManager` flag tells the two apart.
- The contracts comment that lists where a rest day comes from gains `markRest`.

**What must change for the new types to be seen.** A stored `dayOff` is always re-derived from live
inputs (§2). The live inputs must therefore carry the new types, or a `markRest` day would show
«لا يوجد تسجيل» while payroll counts it as a rest day. The places:

- `day-records/day-inputs.ts`: the runtime filter that keeps three decision types keeps the three new
  ones too. The compiler does not catch this one.
- `decisions/live-decision.ts` and `DeriveDayInput.decision.type`: the new types (the compiler catches
  these).
- `derive-day.ts`: the three branches.

**The rest of the places that list statuses** gain `substituteDay` and `mission`. The
`Record<AttendanceDayStatus, …>` tables are found by the compiler. The plain lists and sets below are
not, so each is given its value here; §10 PR 2 names their files.

- **contracts:**
  - `ATTENDANCE_DAY_STATUSES`, `ATTENDANCE_DISPLAY_STATUSES` and `ATTENDANCE_DISPLAY_LABELS` («بدل» /
    "Substitute day", «مأمورية» / "Mission");
  - `displayStatusOf`: both shown as stored;
  - `ATTENDANCE_DECISION_TYPES`: + `markRest`, `markSubstitute`, `markMission`;
  - `attendanceBucket` in `operations.ts`: `substituteDay` → `notScheduled`, `mission` → `present`.
- **api:**
  - `ATTENDED_STATUSES` + `mission`, in both payroll's list (`attendance-quantities.ts`, kept in its
    `as const` form, which the spec's reader requires) and the period figures' copy
    (`period-figures.ts`); `period-figures.spec.ts` pins the two equal;
  - `NOT_EXPECTED` in `period-figures.ts` + `substituteDay`: a «بدل» day is not a working day expected
    of the employee, as `dayOff` is not. Without it «من N يوم عمل» and the presence rate on the
    employee page, the profile tab and «حضوري» would count it as a missed day. `mission` stays
    expected and attended;
  - the sheet order (`sheet-order.ts`);
  - the decisions CSV (`decision-export.ts`): the columns `substituteFor` and `source`, after `type`.
    The day CSV (`attendance-report.ts`) needs no change: it labels through `displayStatusOf` and
    `ATTENDANCE_DISPLAY_LABELS`;
  - the decision fields below.
- **web:**
  - `AttendanceStatusBadge` tone and icon, and the view's tone and icon (`view-parts.tsx`);
  - `ViewStatus` (`view-types.ts`) and its labels (`view-labels.ts`): both statuses as themselves;
  - the month calendar's `QUIET` set and the chart's quiet test + `substituteDay` (drawn like `dayOff`);
  - the employee view's legend: `mission` in the present group, `substituteDay` in "other", so the
    legend's counts still add up to the days;
  - the daily sheet's counters (`FILTER_STATUSES`): `mission` with `present`, `substituteDay` with
    `offDay` («يوم راحة»). D-SO-3 makes «بدل» a day off that is not deducted, and the owner keeps it
    apart from «إجازة», so it does not go with `onLeave`. `COUNTED_STATUSES`'s test already proves
    every status sits in exactly one counter;
  - the decision type labels in HR's decisions list, and `substituteFor` shown on a «بدل» row;
  - the three new types in the decision dialog HR and managers use;
  - i18n in both languages;
  - the operations attendance view, through `attendanceBucket`.

**The decision fields.** The decision model gains two fields. The platform's base schema is strict,
so both are declared, each with a null default; old rows need no backfill.

- `substituteFor`: a date, set on `markSubstitute` only.
- `source`: `'statusOfficer'` on a decision an officer recorded, null on a manager's or HR's.
- `create` writes both and its audit lists them: `substituteFor` from PR 2, and `source` from PR 3,
  whose `createRecorded` is the first path that sets it (§4.5). `AttendanceDecisionDto` gains
  `substituteFor: string | null` and `source: 'statusOfficer' | null`, mapped in `toDecisionDto`.

**The manager and HR endpoint.** `CreateAttendanceDecisionSchema` gains the three types, so HR and
managers can record every outcome an officer can, including on an officer's own day:

- the three carry no times, as `markAbsent` does: the schema's two refinements that single out
  `markAbsent` (an `inAt` required on every other type, times refused on it) take the set
  {`markAbsent`, `markRest`, `markSubstitute`, `markMission`};
- `substituteFor` is required on `markSubstitute`, refused on every other type, and must differ from
  `workDate`. E-7 holds on every path;
- `source` is never sent; the server sets it.

Revoke keeps its own route. HR sees officer decisions in its decisions list with the new labels, and
can revoke them there.

**The decision-review signals.** The per-decider weekly count behind them
(`decisionRepository.countByDecider`, whose filter already leaves out `revoke`) also leaves out
`source: 'statusOfficer'`. Settling days is an officer's whole job, and counting it would flag every
busy officer. A `$ne` filter also matches rows without the field.

### 4.5 Recording an outcome

`POST /hr/attendance/status-officers/decisions`, under `attendance.decideAsStatusOfficer`. Body:

| Field | Rule |
|---|---|
| `employeeId`, `workDate` | Required. |
| `outcome` | `present` \| `absent` \| `rest` \| `substitute` \| `mission` \| `leave` \| `other`. |
| `inAt`, `outAt` | `present` only. `inAt` is required and falls on `workDate`. `outAt` is optional, after `inAt`, and no later than 12:00 on the day after `workDate`. This bound is new and applies to this path only. |
| `substituteFor` | `substitute` only: required, a date different from `workDate` (E-7). |
| `leaveTypeId` | `leave` only: required, and `workDate` must be inside the direct window (§4.6, E-5). |
| `reason` | 3–500 characters, always required. |

The body is `RecordStatusOfficerOutcomeSchema` in contracts: a strict object with the refinements above,
built from the contracts Cairo helpers (`cairoYmd`, `ymdOf`, `addDaysYmd`, `cairoWallClockInstant`). A
bad body is refused with 400 `VALIDATION_FAILED` before the service runs, and the dialog validates with
the same schema. The outcome-to-type map lives in `officer.service.ts` and never goes on the wire:
`present` → `markPresent`, `absent` → `markAbsent`, `rest` → `markRest`, `substitute` →
`markSubstitute`, `mission` → `markMission`, `other` → `markOther`.

The service checks, in this order. Each refusal has its own error code, so the web can word it; the 403s
are built as `AppError(code, 403, message)`, as the IT employee-task rules do, because `ForbiddenError`
takes no code.

| Step | Check | Refusal |
|---|---|---|
| 1. Caller | A serving employee login (§0). | 403 `STATUS_OFFICER_NOT_ELIGIBLE` |
| 2. Authority | At least one of the caller's live, active groups covers the employee (`groupsCovering`). An unknown employee id gets the same answer, so it does not reveal whether the employee exists. | 403 `STATUS_OFFICER_NOT_COVERED` |
| 3. Self | The caller is not the employee: `decideProblem({ canDecide: true, isSubject })`, the same message as today. | 403 `STATUS_OFFICER_OWN_DAY` |
| 4. Range | Not in the future and not before the start of the listing range. | 422 `STATUS_OFFICER_DAY_OUT_OF_RANGE` |
| 5. Frozen | Not frozen (`dayProblem`). | 422 `STATUS_OFFICER_DAY_FROZEN` |
| 6. Still unsettled | `unsettledDays([subject], { from: workDate, to: workDate })` still returns the day. This catches a punch, a leave or a decision that arrived since the page was loaded, including another officer's outcome. | 409 `STATUS_OFFICER_DAY_SETTLED`, «هذا اليوم له موقف بالفعل» / "This day already has a status" |

A missing key is the usual 403 `FORBIDDEN` from `authorize`. For `leave` (§4.6) there are two more
officer refusals after step 6, both 422 and in this order: `STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW` (the
date is outside the direct window) and `STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED` (the type is not one
`typesRecordableFor` offers the employee; when the type exists, its details name why, `gender` for
instance). A refusal from the leave rules themselves is a 422 `BUSINESS_RULE_VIOLATION` whose details
name each broken rule (`[{ code: 'balance' }]` and the like), so the dialog words it as the leave form
does. A leave that loses the race of §4.6 answers the leave module's 409, which carries the generic
`DUPLICATE` code; the officer service rethrows it as `STATUS_OFFICER_DAY_SETTLED`, the same answer as
any other settled day.

The answer is a union declared in contracts, `StatusOfficerOutcomeResultDto`: `{ outcome, decision:
AttendanceDecisionDto }` for the five decision outcomes, and from PR 4 `{ outcome: 'leave',
leaveRequestId }`. The page tells «saved» from «sent to HR» by the decision's status. The map from
outcome to decision type is typed over the outcomes other than `leave`, so adding `leave` in PR 4 does
not break it.

**Write.**

- Every outcome but `leave` goes through `decisionService.createRecorded(ctx, subject, input)`. The
  current `create(ctx, flags, input)` keeps its first lines (load the employee, then `decideProblem`
  with the caller's `attendance.decide` flag) and then calls `createRecorded` with `source: null`.
  `createRecorded` holds the rest of today's `create`, unchanged and in order: the frozen read and
  `dayProblem`, `hadEvidence`, the direct window for the employee's branch, the status (`applied` inside
  the window, `pendingHr` on an older day, which goes to HR's existing queue, E-5), the insert with
  `source` and `substituteFor`, the `attendanceDecision` audit (with `source` among its fields), and
  `computeDay` unless the decision is pending. The officer service calls it with
  `source: 'statusOfficer'` and answers 201 with the decision variant of the result union.
- `leave` goes through §4.6.

**Two outcomes on one day.** Step 6 refuses a day that already has an outcome, so a second officer who
loaded the page earlier gets the 409 «هذا اليوم له موقف بالفعل». Two saves in the same instant can both pass
step 6; they end as for two managers today (E-2, §3.1), and both are audited.

**HR and managers are not bound by step 6** (E-2). A manager or HR decision made after an officer's
replaces it under the existing newest-wins rule.

**Undoing an outcome.** Officers do not undo outcomes in this design (§9). HR revokes an officer's
decision in its decisions list, which makes the day unsettled again. An officer's leave is final (E-8).

### 4.6 «إجازة» as a real leave

A group's officer records it and approves it in one call, as below. A **manager on the org chart**
records it the same way and does not finish it (reporting lines, Q-RL-2): the request keeps the manager's
own step as approved and waits at HR's (`recordedBy: 'manager'`, `pendingHr`), and HR is told. The page
says so before anything is sent (`StatusOfficerDayDto.leaveNeedsHr`) and after (`awaitsHr` on the answer).
The day leaves the page while the leave waits (§4.3 rule 3) and comes back if HR refuses it.

One new method in the leave module. The officer service calls it; the leave module does not import the
officer module.

**`leaveRequestService.recordOnBehalf(ctx, { employeeId, typeId, date, reason, recordedBy })`**, called
only for a date inside the direct window (E-5). It reuses `submit` through three private helpers
extracted from it, so the two paths cannot drift:

- `insertReserved(...)`: today's insert, atomic balance reservation (whose failure now carries the
  detail `balance`) and post-insert re-check of overlap, taking the initial status, the chain pin and
  `recordedBy`. On a failed reservation the row is hard-deleted and the 422 'insufficient leave
  balance for the requested span' is rethrown. A request that loses the re-check has its reservation released with the note
  'conflicting concurrent request' and is kept as `rejected` with that `cancelReason`, and the call
  answers 409; the row stays visible to HR as a trace of the race, and to the employee in their own
  leave list (§5).
- `recordFiled(...)`: the `leaveRequest` audit and the `hr.leave.requested` event.
- `catchUp(doc, byUserId)`: the activate and complete steps that `decide` repeats in two places
  today.

`submit` keeps its own employee and permission checks, `validate`, chain routing and pin, then calls
`insertReserved`, `recordFiled` and `notifyPendingApprover`, as today.

`recordOnBehalf`:

1. Loads the employee and the active leave type, and refuses a type outside E-9 through
   `officerLeaveTypeProblem` in a new `officer-leave-types.ts`: one that requires an attachment (its gate
   needs a certificate the officer does not have), draws on no balance, changes the employee's status, or
   does not match the employee's gender (`genderAllows`, which `validate`'s gender check also uses).
2. Computes the one-day span `[date, date]`, full day, and its countable days.
3. Runs `validate`. Every hard violation refuses, with a `BusinessRuleError` whose details list the
   rules broken (`submit` today throws without details; its message stays the same). Balance, overlap,
   countable days, probation, gender and a pending exit all apply. Soft rules do not block, as for HR
   filing on someone's behalf. The overlap check counts `completed` leaves too (below).
4. Calls `insertReserved` with status `pendingHr` and no chain pin. `pendingHr` covers no day, and only a
   holder of `leave.approve` could decide it; `submit`'s own routing would pin an approval chain that
   never decides this request, so `recordOnBehalf` never calls `chainFor`, `initialStatusFor` or `pinOf`.
   The re-check counts `completed` besides `LEAVE_BLOCKING_STATUSES`: the winner of a race for a past
   day completes in the same call, so without `completed` the loser would not see it.
5. Calls `recordFiled`, with an extra audited change `recordedBy: 'statusOfficer'`, so every leave on the
   bus still reads requested → decided → started → ended for rule and automation consumers.
6. Approves with a guarded update, as `decide` does: `pendingHr` → `approved`, pushing one approval
   `{ step: 'officer', deciderUserId, decision: 'approved', comment: null, at }`: the officer's reason is
   the request's own `reason`, and the leave page shows it there once. A null result is a
   409 'the request was already decided'. Then the `leaveDecision` audit (step `officer`), the
   `hr.leave.decided` event with step `officer`, and the employee's notification with the existing
   approval template (`hr.leave.requestApproved`).
7. Calls `catchUp`, as `decide` does: `approved` → `active` (`hr.leave.started`, which recomputes the
   day to `onLeave`), and for a past day → `completed` at once (the reserved day moves to consumed,
   `hr.leave.ended`). A leave for today stays `active` until the 01:00 UTC job completes it, as any
   leave approved for today does. Completing it at once would hide it from every reader that counts
   `approved` and `active` but not `completed` (§2): the team calendar and fleet's driver availability
   would not show the leave. Instead, `earlyReturn` refuses a leave whose
   `recordedBy` is `statusOfficer`, because attendance ignores a return date and a return would give
   the day back while the day still reads as leave (E-8); the leave detail page does not offer it.
   Until the nightly job, payroll refuses to freeze the month that holds today, as for any leave
   approved for today.

It never runs `notifyPendingApprover` or `notifyChainApprovers` (their text says the request awaits the
reader's decision). The leave-start and leave-end status drives cannot happen, because E-9 types do not
change the employee's status.

The request stores `recordedBy: 'statusOfficer'`: contracts `LEAVE_RECORDED_BY = ['statusOfficer']`, a
model field `recordedBy?: LeaveRecordedBy | null` with default null (optional in TypeScript because lean
reads of old rows return undefined; the mapper reads `doc.recordedBy ?? null`), and a `recordedBy` field
on `LeaveRequestDto`. Old rows are not migrated. Audit is under `hr/leaveRequest`, as for any leave.
It cannot be undone afterwards (E-8): nothing cancels a leave that has started, and early return
refuses it.

The approval step gains `'officer'` through one constant, `LEAVE_APPROVAL_STEP_NAMES = ['manager', 'hr',
'officer']`, used by the model's `LeaveApprovalStep.step`, `LeaveApprovalStepDto.step` and
`LeaveDecidedPayloadV1.step`; the Mongoose field is already a plain string. The leave detail page labels
it «مسؤول المواقف» / "Status officer" (i18n key `leave.step.officer`). `pendingStep` never takes
`'officer'`.

`hr.leave.decided` is consumed by the notification-rule bridge and the automation trigger bridge, both
subscribed to every catalogued event, and is described to integrators by `GET /automation/events`. The
step enum gaining `'officer'` is an additive change, so the payload keeps `LeaveDecidedPayloadV1`
(`docs/02-architecture/event-catalog.md`, Explicit versioning). After the change an automation filter on
`step eq 'officer'` is accepted, and one on `step eq 'hr'` does not match officer leaves. A decision on
the approval chain still carries the rung's index as its step (`'0'`, `'1'`, …; leave design §16.2
item 6), outside the declared enum, so no filter can select it by step: a gap older than this design
(§11), which the enum gaining `'officer'` neither closes nor widens.

The dialog offers «إجازة» only on a row inside the direct window, with the leave types from
`my-days/:employeeId/leave-types` (§4.3). A refusal from the
server is shown in the dialog in the leave rule's own words, `leave.rule.<rule>` from the refusal's
details, as the leave form shows them (§4.9). A message can say that the
balance is not enough; the officer is the approver of this leave, as a manager approving one is.

### 4.7 The morning notification

A scheduled task declared in `hrModule.scheduledTasks`: `{ key: 'hr.attendance.statusOfficerReminder',
description, cron: '20 6 * * *', ownerService: 'hr', handler }`, with the default retry (a retry is safe
under the idempotency key). The cron is UTC: 08:20 Cairo in winter, 09:20 in summer. It runs after the
nightly compute and the absence notices (`10 6 * * *` UTC). Its logic is
`statusOfficerReminderService.remindAll()` in `status-officers/officer-reminder.ts`:

1. The rule of §4.1 over the whole company (`loadSettlers()`): who settles whose days. It names only
   people who serve and have an active account (§0), so nobody is told of days their page shows empty.
2. Everybody somebody answers for; none, nothing to do.
3. `unsettledDays` once over all of them, from the start of the listing range to **yesterday**. Today's
   shifts may not have ended.
4. For each unsettled day, whoever settles that employee's days: a group's officers or the manager on the
   org chart, never the employee themselves.
5. Each of those people's count, each (member, date) once, so the count is the page's. The pure count is
   `countsPerOfficer`, exported for the unit spec.
6. When the count is above zero, one in-app notification to that officer's login:
   `notificationsService.notify({ template: HrAttendanceTemplates.StatusOfficerDaysWaiting, to: { userIds:
   [userId] }, data: { count }, entityRef: { moduleId: 'hr', entityType: 'attendanceStatusDecisions',
   entityId: officerEmployeeId } }, { idempotencyKey })`. The template is written literally at the call,
   because `hr.seed.spec.ts` finds sends in that form. The reference names the officer, who is an
   employee (§0); the recipient is the login that reads the page.
   - A notification has no link field: the bell and the push open `notificationTargetPath(entityRef)`.
     `ENTITY_ROUTES` in `packages/contracts/src/platform/notification-target.ts` gains
     `'hr/attendanceStatusDecisions': () => '/attendance/status-decisions'`, which ignores the id as
     `hr/attendanceDay` does.
   - The idempotency key is `hr.attendance.statusOfficerDaysWaiting:<userId>:<Cairo date>`, with the
     login's user id: the platform keeps one notification per recipient and key, and the recipient is
     the login, so the key names what the platform deduplicates on. It returns the existing
     notification for the same recipient and key, and its unique index (`ux_recipient_idempotencyKey`)
     turns a racing duplicate into a conflict, which step 7 absorbs. A second run the same day sends
     nothing, even when the count has moved since.
7. Each officer is handled in a try/catch: one failure is logged and does not stop the rest. The run
   logs the officers counted, notified and failed.

The template: key `HrAttendanceTemplates.StatusOfficerDaysWaiting` =
`'hr.attendance.statusOfficerDaysWaiting'` in `packages/contracts/src/modules/hr-attendance.ts`, seeded in
`hr.seed.ts` after `MissingCheckout` with category `hr`, priority `normal`, subject «أيام بانتظار تحديد
الموقف» / "Days waiting for a status", the body of §4.10 with `{{count}}` in both languages, channel
in-app only, variable `count`, and no expiry, like the other attendance templates.

The body has no counted noun after the number: «أيام موظفيك بدون موقف: {{count}} — حدّد موقفهم.» /
"Days of your employees with no status: {{count}} — set their status." An Arabic counted noun takes five
forms («يوم واحد · يومان · 3 أيام · 11 يومًا · 100 يوم»), which the group card's `unsettledCount` picks
in the browser through `pluralKey`. A template body is rendered on the server by plain substitution
(`notification.rendering.ts`: no conditionals, no plural forms), and the bell shows the rendered text, so
the five forms cannot be chosen there; the leave templates' «({{days}} يوم)» shows what a noun after the
number reads like for most counts. Passing the counted phrase in as data instead would need a second,
server-side copy of `plural.ts` and would split one sentence across the template and the code. The
number after a colon agrees with nothing, in either language.

### 4.8 What HR sees

- On the settings tab, from PR 3, each group's card shows its **unsettled count** over the listing range
  up to yesterday, and how many of its members have no working hours (E-6). HR sees which groups, and so
  which officers, are behind. A zero figure is left out, as `NotificationRulesPage` leaves it out; the
  member count is always shown, a zero in words of its own («لا تشمل أي موظف الآن»), as that page says
  «لم تُنفَّذ ولا مرة».
- On the daily sheet an unsettled day shows «غائب» (owner, 2026-12-24; the officers' own list keeps «لا يوجد تسجيل», D-SO-4), and HR can still decide
  it.
- Officer decisions appear in HR's decisions list with the new type labels; HR revokes them there.
  Officer leaves appear among leave requests, with the step «مسؤول المواقف» (§4.6).

### 4.9 Screens

**Settings tab «مسؤولو المواقف والإجازات»** (`/hr-settings/status-officers`), in the attendance group of
`HR_SETTINGS_HUB`, after «ساعات العمل».

- It follows the HR settings screens (`NotificationRulesPage` for the card list): a breadcrumb back to
  «الإعدادات», «مجموعة جديدة» in the header, then one card per group.
- A card shows the name, an active or stopped badge, «تشمل طلبات الإجازة» when it does, the officers and
  the member count; from PR 3 also the unsettled and no-working-hours counts. It has Edit and Delete;
  Delete asks first. The officers are the job titles, then the people named before them, each with their
  job title in brackets — «الاسم (المسمى)», the name alone when none is on file — as HR's announcements
  preview lists one fact after each name. An active group none of whose officers can act says so in amber.
- The editor is a dialog with:
  - the name;
  - the officers: a searchable list of the job titles (`GET /officer-titles`, `OfficerTitles.tsx`), and
    under it each one chosen with who holds it now — name, branch, and a green «لديه حساب مفعل», a red
    «ليس لديه حساب مفعل» or «ليس على رأس العمل» — or «لا يشغل أحد هذا المسمى الآن» in amber. A title
    stopped since stays, marked, until removed;
  - the people named one by one before, when there are any: chips marked the same, each with a ✕, and no
    way to add another;
  - «تشمل طلبات الإجازة», ticked on a new group;
  - the filter: branches, company departments and sections (one choice per company unit, as the
    employees list shows them), job titles, and direct managers (the people picker, where a manager's
    job title is the one on the employee file their login is linked to). Every person in the pickers
    carries their job title — «عايز أزود المسمي الوظيفى لكل أسم بيظهر»: a second line under the name on a
    result, after the name on a chip. Once branches
    are chosen, the department, section and job lists offer only what those branches have — «كل حاجه
    تكون موجوده للفرع المختار بس ولو حطيت اكتر من فرع تظهر اللي موجوده فالافرع دي بس» (owner,
    2026-12-21): a department or section a chosen branch has a copy of; a job the org chart places
    in a department or section the chosen branches have (ADR-038), or that somebody there holds
    (`GET /job-holdings`), narrowed further by the chosen departments and sections, where a choice
    with no job there leaves the level above to decide; until the holdings are read (or if the read
    fails), the job list is narrowed as with no branch. With no branch chosen the lists are the whole
    company's. A pick already made stays on its list, ticked, wherever it is, so it can be unticked:
    dropping it would widen the group on save. What a department or section pick stores is
    unchanged: every copy of it in the company (`apps/web/src/modules/hr/status-officers/lib/branch-lists.ts`);
  - the employees added by name and the employees excluded by name (the same search box over
    `GET /employees`, §4.1);
  - an active switch;
  - a preview: how many employees the group covers, and the first names, each with its job title in
    brackets as on the card. A group that covers nobody says so in amber («لا تشمل المجموعة أي موظف»),
    as `RuleEditor` shows an audience that reaches nobody.

**Officer page «تحديد موقف الموظفين»** (`/attendance/status-decisions`), a sidebar row in «الحضور
والإجازات» on `attendance.decideAsStatusOfficer`, from PR 5. The super-admin role holds every key (§4.2),
so a super-admin sees the row too; the page lists nothing for one who settles nobody's days.

- A table of unsettled days: date, code, name, department / section, job title, branch, the status
  badge and the expected hours. A row outside the direct window says its outcome will wait for HR.
  The date is written isolated (`<bdi>`), here and in the dialog, never in a `dir="ltr"` box: an
  Arabic date carries right-to-left marks between its parts, which a left-to-right box reorders
  («142026/12/» for 14/12/2026).
- Filters: one day or the whole range, groups (several, shown only to a reader with two or more), and
  search. They live in the address bar, as on the daily sheet, and are not remembered between visits:
  the morning notification counts the whole list, and a remembered narrowing would show fewer days than
  it promised, or an empty list while days wait. What the bar names that does not hold is ignored, so
  the list still shows: a day that is not a date, and a group that is not one of the reader's — a link
  another officer shared, or a group HR has since stopped, deleted or taken this officer off, which the
  server would answer by refusing the whole list. Until the reader's groups are known, the bar's are
  asked as they are.
- Each row has «تحديد الموقف». An empty state says nothing is waiting. The list empties as it is
  worked, so a page past the last (its rows settled, by this officer or by another between two polls)
  moves back to the last page, and shows itself loading until that page's rows arrive: the empty state
  never says nothing is waiting while days do.
- It follows `MobileDevicesPage`, the attendance page that is a filtered table with a row action opening
  a dialog, and reuses `AttendanceDayStatusBadge`, `cairoTime` and the shared list components.
- It calls only the four officer endpoints. An officer holds no other key, so the sheet, the branch
  options, employee photos or the leave types endpoint would answer 403.

**The dialog** («تحديد الموقف») has the outcomes as a native radio group with none chosen at first
(«إجازة» only on a row inside the direct window, with a note that it goes to HR when a manager records
it, §4.6); the fields the chosen outcome needs (arrival and
departure times, the replaced date, the leave type); the mandatory reason; Save and Cancel. It stays
open while a save runs (Cancel, the ×, Escape and an outside click do nothing then): the refusal is said
in the dialog alone, and a closed dialog would drop the answer. Its fields are held then too (one
disabled `fieldset`), so what is saved is what it shows, and a refusal answers the form on screen.
The outcome group is named «الموقف» / "Outcome" (§4.10), not "Status", which in English is the page's
status column.

- `DayDecisionDialog` cannot serve: its «حاضر» sends no departure and places both times on the work
  date. The officer's departure may fall on the next day, up to 12:00 (§4.5): a departure at or before
  the arrival means the next day. The Cairo wall-clock conversion moves out of `DayDecisionDialog` into a
  shared `cairo-instant.ts`, so both dialogs use one copy.
- A refusal is shown in the dialog (`role="alert"`): the officer codes in their own words (§4.10, worded
  once in the shared error table); a leave rule refusal as `leave.rule.<rule>` for each rule in its
  details, as the leave form words them; anything else through `errorMessage`. `errorMessage` alone
  would show the server's English sentence for a leave rule.
- «يوم واحد» on the page filter sends `from` and `to` equal; the query has no date field.
- On success the row leaves the list; on a 409 the list is fetched again, so a day someone else settled
  leaves it too.

### 4.10 Interface strings

| Where | Arabic | English |
|---|---|---|
| Settings tab | مسؤولو المواقف والإجازات | Status and leave officers |
| Officer page and sidebar row | تحديد موقف الموظفين | Set employees' status |
| Row action and dialog title | تحديد الموقف | Set status |
| The dialog's outcome group (apart from the page's status column, «الحالة» / "Status") | الموقف | Outcome |
| New group | مجموعة جديدة | New group |
| Interface label of an officer | مسؤول المواقف | Status officer |
| Managed role | مسؤول مواقف الحضور | Attendance status officer |
| Outcomes | حاضر · غياب بدون إذن · راحة · بدل · إجازة · مأمورية | Present · Unexcused absence · Rest day · Substitute day · Leave · Mission |
| Day already settled (409, `STATUS_OFFICER_DAY_SETTLED`) | هذا اليوم له موقف بالفعل | This day already has a status |
| `STATUS_OFFICER_NOT_ELIGIBLE` | حسابك غير مرتبط بموظف على رأس العمل، فلا يمكنك تحديد المواقف | Your login is not linked to a serving employee, so you cannot set statuses |
| `STATUS_OFFICER_NOT_COVERED` | هذا الموظف ليس من الموظفين الذين تحدد مواقفهم | You do not set the status of this employee |
| `STATUS_OFFICER_GROUP_NOT_YOURS` | هذه المجموعة ليست من مجموعاتك | This group is not one of yours |
| `STATUS_OFFICER_OWN_DAY` | لا يمكنك تحديد موقف يومك | You cannot set the status of your own day |
| `STATUS_OFFICER_DAY_OUT_OF_RANGE` | هذا اليوم خارج الفترة المتاحة | This day is outside the period you can settle |
| `STATUS_OFFICER_DAY_FROZEN` | جُمّد هذا اليوم للرواتب | This day was frozen for payroll |
| `STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW` (in the words of the setting that sets the window, «عدد الأيام التي يبتّ فيها المسؤول منفردًا») | لا يمكن تسجيل إجازة لهذا اليوم، فهو أقدم من الأيام التي تبتّ فيها منفردًا | Leave cannot be recorded for this day: it is further back than you may decide alone |
| `STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED` | لا يمكن تسجيل هذا النوع من الإجازات من هنا | This leave type cannot be recorded here |
| Self-appointment refused, by the job held | لا يمكنك اختيار المسمى الذي تشغله؛ يختاره غيرك ممن يملك هذه الشاشة | You cannot choose the job you hold: another holder of this screen does |
| Self-appointment refused, on the leave tick | أنت من مسؤولي هذه المجموعة، فلا يمكنك إضافة طلبات الإجازة إليها | You are one of this group's officers, so you cannot add leave requests to it |
| A «إجازة» recorded by a manager, before and after it is sent | ستُرسَل الإجازة إلى الموارد البشرية للاعتماد · سُجِّلت الإجازة، وأُرسلت إلى الموارد البشرية للاعتماد | The leave will be sent to HR for approval · The leave was recorded and sent to HR for approval |
| Older day note | سيُرسَل إلى الموارد البشرية للاعتماد | Will be sent to HR for approval |
| Morning notification (subject) | أيام بانتظار تحديد الموقف | Days waiting for a status |
| Morning notification (body; no counted noun after the number, §4.7) | أيام موظفيك بدون موقف: {{count}} — حدّد موقفهم. | Days of your employees with no status: {{count}} — set their status. |
| Leave approval step | مسؤول المواقف | Status officer |

## 5. Failure modes and edge cases

| Case | What happens | Handled by |
|---|---|---|
| An officer is removed from every group, or leaves the job title | `syncOfficerGrants` takes the role back, unless they manage somebody on the org chart; the sidebar row disappears on their next request. Their outcomes stay, with their name. | §4.2 |
| An officer is suspended or exits | An exit always suspends the login (`employee-action.service.ts`), so the officer cannot sign in. A suspension that keeps the login leaves the role until the next sync, but every officer request reads the employee's status (§0) and refuses. | §4.2, §4.5 step 1 |
| An officer is reinstated or rehired, or their account reactivated | The `hr.employee.actionApplied` or `platform.user.statusChanged` subscription re-syncs their grant at once. A rehire is followed through `actionApplied`: the login it reactivates is switched on before the employee is saved. | §4.2 |
| A member is suspended | Their no-punch days are listed and counted, as the daily sheet lists them: neither attendance nor payroll knows suspension periods today, only the current status. The officer settles them like any other day, or leaves them to HR. | accepted |
| A group is deactivated or deleted | Its officers lose the role unless they still settle somebody's days. Its members go back to their manager on the org chart, once the lines are in use. | §4.2 |
| A group's titles are all vacant, or its only officer is the member | It is no answer for that member: the org chart answers, and then HR. | §4.1 |
| A punch, leave or decision arrives after the page loaded | The write re-checks §4.3 and answers 409. | §4.5 step 6 |
| Two officers, or two outcomes, on one day | The second is refused by the re-check. Two saves in the same instant both land; the newer decision is in force, a leave beats a decision, and of two leaves `submit` keeps one. | §4.5 step 6, §3.1 |
| A manager or HR decides a day an officer already settled | The newer decision wins, as today (E-2). | §4.5 |
| A leave is approved through the normal flow after an officer's «راحة» | Leave comes before decisions in `deriveDay`, so the day becomes `onLeave`. The decision stays recorded and has no effect, as for any decision on a leave day. | existing order |
| An officer records «إجازة» by mistake | It stands, as any approved past-day leave does, and early return refuses it; HR corrects the balance with the existing adjustment. | E-8 |
| The employee, or HR on the leave form, files a leave for a day an officer already recorded | The form's overlap check refuses it: it counts a leave that is `active`, as the officer's is for today, and one that is `completed`, as it is for a past day (leave design L13). | §4.6 step 7 |
| The leave write fails between filing and approval (a database error) | The request stays `pendingHr` with its day reserved, waiting for HR like any other request: it is in HR's leave queue and in its approval reminder (`remindPendingApprovals`), and HR approves or rejects it. The day reads as settled (a pending leave, §4.3 rule 3), so the officer's retry is answered 409. A failure after the approval is finished by the nightly activate and complete jobs. | accepted |
| An officer's leave loses the race of §4.6 | Its request stays `rejected`, its reservation released, as a trace for HR. The employee sees it too, in their own leave list: a rejected request they never filed, whose detail shows the leave form's English `cancelReason` "conflicting concurrent request". Only two saves in the same instant produce it. | accepted |
| A day older than the direct window | A decision outcome is stored waiting for HR; «إجازة» is not offered. | §4.5, E-5 |
| The nightly compute missed a day | The day has no stored row; it is still a candidate and is listed. | §4.3 step 2 |
| The first days after release | The listing range opens on up to about six weeks of unsettled history at once, and most of it is older than the direct window, so it lands in HR's old-day queue. The volume is not known before release; the unsettled counts on the group cards (§4.8) show it to HR first. | accepted |
| The employee is a member of their own officer's group and is that officer | Their own rows are not listed, and the write refuses them. Another officer, a manager or HR settles them, with any outcome (§4.4). | §4.3, §4.5 step 3 |
| `countAbsence` is switched on later | Newly derived days read `absent` instead of `noRecord`; rule 1 covers both, through the same `resolveDayStatus` the sheet uses. Undecided days are then deducted, which is that setting's purpose. | §4.3 rule 1 |
| The direct window differs per branch | Each employee's window is resolved for their branch; the row says whether its outcome waits for HR. | §4.3 |
| A payroll month is frozen | Its days are neither listed nor writable. | §4.3 rule 4, `dayProblem` |
| A settings-key holder with a branch-scoped grant | The tab shows, and every request answers 403 with the reason. | §4.2, §6 |

## 6. Security

- Every officer route is behind `authenticate` plus the officer key. The authority is the caller check
  and the rule of §4.1 inside the service, on every read and write. An employee whose days are not the
  caller's is a 403 on write and absent from reads.
- Every settings route, reads included, needs the settings key **at organization scope**, as
  notification rules require for their writes, their check and their audience options. A group resolves
  members company-wide, the preview names them, the people search lists every employee login, the job
  titles name their holders and the employee search every employed person, so a branch-scoped holder could
  otherwise read or write beyond their branch.
- The settings key is a power over who decides attendance and who approves one-day leave. Its holder
  cannot name themselves (§4.2), and every group change is audited with the officers before and after.
- The managed role carries only `attendance.decideAsStatusOfficer`, at `own` scope. It grants no
  `attendance.view`, no `attendance.decide` and no leave key.
- An officer sees, for the people whose days they settle only: name and employee code; branch, department,
  section and job title; the date, the day status and the expected hours. They do not see punch times,
  locations or photos, pay, balance figures, or the employee file (gender, national id, contact details
  and the like). A leave refusal names the leave rules the leave breaks (§4.5, §4.6), as the leave form
  names them, with no figure from the file: that the balance is not enough, and also that the employee is suspended, on probation, short of the type's service months or
  has an exit scheduled by that day. The officer is told because they are this leave's approver, as a
  manager approving one is. Whether those last four may reach an officer is put to the owner (§12).
- As its creator, the officer can open a leave they recorded by its id through the leave module's
  detail route (`GET /hr/leave-requests/:id`, open to a request's creator), the rejected trace of a race
  they lost included: its type, day, reason and approvals. The request carries no balance and no
  gender.
- The group topic `hr.attendanceStatusOfficerGroup` joins on the settings key
  (`realtime-registry.ts`). The officer key adds no topic: officer decisions publish on the existing
  `hr.attendanceDayDecision` and officer leaves on `hr.leaveRequest`, whose rooms need `attendance.view`
  and the leave keys, which officers do not hold, and an `own` grant joins no room. The officer's page
  therefore gets no live push. It refetches after its own save, when the window regains focus (set
  explicitly: the app's default is off) and every
  60 seconds; the §4.5 step-6 re-check (409) is what keeps a stale row from being settled twice. The
  morning notice's reference `hr/attendanceStatusDecisions` (§4.7) is excluded from the topics for the
  same reason, and because nothing is audited under it.
- Neither key goes on the `svc.attendance` integration role.

## 7. Observability

- Each officer decision is audited under `hr/attendanceDayDecision` (action `attendanceDecision`) with
  `source: 'statusOfficer'` in its changes. Each officer leave is audited under `hr/leaveRequest`.
- Each group change is audited under `hr/attendanceStatusOfficerGroup`, with the officers before and
  after. That is the record of who was made an officer and when; the role grant itself writes no audit
  row, as for Compliance's reader.
- The reminder job logs officers counted, notified and failed.
- The go-live grant writes its run row with the roles changed, by name, as `working-hours-grants.ts`
  does.

## 8. Testing

- **Pure:**
  - the filter query, the empty-filter rule and the include and exclude arithmetic;
  - the unsettled rule (§4.3) over each day status;
  - `deriveDay` for the three new types;
  - `displayStatusOf`, the labels and `attendanceBucket`;
  - the payroll contribution of `mission` and `substituteDay`;
  - the `present` time bound;
  - the reminder's count and idempotency key.
- **Integration** (Mongo memory server, as the attendance specs do):
  - group create, update, delete, version conflict, organization scope on every route, and the
    self-appointment refusal (adding oneself refused; editing a group one was named on allowed);
  - grant sync on create, update, delete and deactivate, and the boot reconcile;
  - the go-live grant (copied once; a removed key stays removed);
  - `my-days` returns only covered members' unsettled days in the range, never the reader's own;
  - each outcome's end state on the stored row **and on the daily sheet** (a `markRest` day shows «يوم
    راحة» there, not «لا يوجد تسجيل»);
  - an older day lands `pendingHr`; «إجازة» on an older day is refused and gets no leave types;
  - «إجازة» deducts the balance and makes the day `onLeave`; a type outside E-9 is refused;
  - refusals: inactive caller, outside group, self, frozen, already settled (including by another
    officer);
  - a day with no stored row is listed;
  - HR and managers can record the three new outcomes.
- **Web:**
  - the hub tab order (`hr-settings.spec.tsx`) and `hubPermissions` (`navigation-hubs.spec.ts`);
  - the attendance routes, guards and sidebar rows (`attendance-routes.spec.ts`), and the sidebar row
    count (`apps/api/src/seed-navigation.spec.ts`);
  - i18n in both languages for every new status, type and screen;
  - the editor and the dialog (fields per outcome, required reason, server errors shown).

## 9. Out of scope

- A «بدل» balance (days earned and used). D-SO-3 defers it.
- Per-employee or rotating rest days set in advance. «راحة» here is settled after the fact, day by day.
- Notifying HR about, or escalating, a day nobody settled. D-SO-4 leaves it «لا يوجد تسجيل».
- Officers seeing punches, the month view or late days. The page is about days with no punch.
- **Officers undoing their own outcomes**, and a list of the outcomes they recorded. HR undoes a mistaken
  decision (§4.5). This can follow if the owner asks.
- **Undoing a completed leave**, an officer's or anyone's (E-8). It needs a consumption reversal that
  payroll's leave read sees and a refusal on frozen months, designed with the leave and payroll owners.
- Closing the existing gap that `attendance.decide` holders can decide any employee (§2). It is
  separate, and this design does not widen it.
- A shared, list-driven managed role and a shared active-employee-login picker. This module copies
  Compliance's picker service, and IT's employee-task people search is a third of the same kind. Moving
  them into the platform is a refactor of its own, outside this feature.

## 10. Delivery plan

Five pull requests, each merged once CI is green, in this order. Paths are from the repository root.
Every PR also updates this document's status lines and `CHANGELOG.md`. A PR that changes what another
design describes updates that design too, as its entry says (PR 2 the attendance module design, PR 4
the leave management design). A "page entry" below is a page declared in a module's
`pages` (as `hr.module.ts` declares HR's); a "screen" is what the browser shows.

**PR 1 — groups and the settings tab** (§4.1, §4.2, §4.9). **Built:** pull request #900.

- Created:
  - `packages/contracts/src/modules/hr-attendance-status-officers.ts`: the group schemas, limits and
    DTOs, and the query of the two searches;
  - in `apps/api/src/modules/hr/attendance/status-officers/`: `group.model.ts`, `group.repository.ts`,
    `group.service.ts`, `group.controller.ts`, `group.routes.ts` (the settings routes of §4.1),
    `members.ts` (membership), `people.ts` (the people search and the officer check) and `index.ts`;
  - `apps/api/src/modules/hr/go-live/status-officer-grants.ts`: the one-time copy of the settings key;
  - in `apps/web/src/modules/hr/status-officers/`: `api/status-officer-api.ts`,
    `components/GroupEditor.tsx`, `components/PeoplePicker.tsx` (one search box over `/people` and
    `/employees`) and `pages/StatusOfficersPage.tsx`.
- Modified:
  - `packages/contracts/src/index.ts` (the export) and `packages/contracts/src/platform/navigation-hubs.ts`
    (the tab `status-officers` in the hub's `attendance` section, on the settings key);
  - `apps/api/src/modules/hr/hr.module.ts`: the settings key, the page entry `hr.status-officers` and the
    router mount;
  - `apps/api/src/server.ts`: the go-live copy;
  - `apps/api/src/platform/realtime/realtime-registry.ts`: the group topic on the settings key;
  - `apps/api/src/modules/hr/employee-management/employees/employee.repository.ts`: `countForAudience`;
  - `apps/api/src/workforce-reset/targets.ts` and
    `apps/api/src/modules/hr/employee-management/employees/employee-name-copies.ts`: the new collection
    and its `name`;
  - `apps/web/src/modules/hr/settings/routes.tsx` (`SETTINGS_SCREENS`),
    `apps/web/src/platform/localization/i18n.ts` and
    `apps/web/src/platform/realtime/invalidation-registry.ts`.
- Tests:
  - created: `status-officers/members.spec.ts` (the filter query, the empty-filter rule, include and
    exclude), `go-live/status-officer-grants.spec.ts` and
    `apps/api/tests/integration/hr-status-officer-groups.spec.ts` (the go-live copy, organization scope
    on every route, preview and count, the employee search without `employee.view`, name taken,
    non-employee and suspended officers, self-appointment, an officer named by another holder editing,
    stale version, delete);
  - pinned counts moved: `apps/api/src/platform/kernel/page-registry.spec.ts` (98 pages over 351
    permissions, 324 assigned, HR 45 pages), `packages/contracts/src/platform/navigation-hubs.spec.ts`,
    `apps/web/src/modules/hr/settings/hr-settings.spec.tsx` and
    `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` (the new page has nothing to remember).
- Docs: this document and `CHANGELOG.md`.
- No officer permission, role, page entry or screen yet: a group grants nothing until PR 3.

**PR 2 — the three decision types and two day statuses** (§4.4). Every value is given in §4.4.
**Built:** pull request #904.

- contracts, modified:
  - `packages/contracts/src/modules/hr-attendance.ts`: `ATTENDANCE_DAY_STATUSES` (`substituteDay` and
    `mission` after `noRecord`), `ATTENDANCE_DISPLAY_STATUSES`, `ATTENDANCE_DISPLAY_LABELS`,
    `ATTENDANCE_DECISION_TYPES` (the three before `revoke`), `CreateAttendanceDecisionSchema` (the types,
    `substituteFor` and the refinements), `AttendanceDecisionDto` (`substituteFor`, `source`), and the
    comments that say nothing derives `dayOff` and that only `markAbsent` decides a day outright;
  - `packages/contracts/src/modules/operations.ts`: `attendanceBucket` and its comment;
  - `packages/contracts/src/modules/hr-payroll.ts`: the comment listing the attended statuses.
- api, modified, under `apps/api/src/modules/hr/`:
  - `attendance/decisions/live-decision.ts`: the type union, and a new exported
    `LIVE_DECISION_TYPES` (every decision type but `revoke`);
  - `attendance/day-records/day-inputs.ts`: the runtime filter and its type read `LIVE_DECISION_TYPES`
    and `LiveDecision`, so the compiler sees them from now on;
  - `attendance/day-records/derive-day.ts`: the three early returns and the header comment;
  - `attendance/day-records/sheet-order.ts`: `mission` in the present group, `substituteDay` beside
    `dayOff`;
  - `attendance/day-records/period-figures.ts`: `ATTENDED_STATUSES` and `NOT_EXPECTED`;
  - `attendance/day-records/resolve-display-status.ts`: comments only (`dayOff` is derived again, by
    `markRest`, and stays re-resolved);
  - `attendance/decisions/decision.model.ts`: `substituteFor` and `source`;
  - `attendance/decisions/decision.service.ts`: `create` writes both (`source` null) and audits
    `substituteFor`; the revoke row writes both as null; `toDecisionDto` maps them with `?? null`,
    because lean reads of rows written before PR 2 skip schema defaults;
  - `attendance/decisions/decision-export.ts`: the two CSV columns;
  - `attendance/decisions/decision.repository.ts`: `countByDecider` leaves out
    `source: 'statusOfficer'` (no row has it until PR 3);
  - `payroll/compensation/attendance-quantities.ts`: `ATTENDED_STATUSES` and its header comment.
- web, modified, under `apps/web/src/modules/hr/attendance/` unless named:
  - `pages/DailySheetPage.tsx`: `FILTER_STATUSES` and the comments that count the statuses;
  - `views/view-types.ts`, `views/view-parts.tsx` (tone: `mission` ok, `substituteDay` muted; icons),
    `views/MonthCalendar.tsx` (`QUIET`), `views/view-charts.tsx` (the quiet test) and
    `views/EmployeeAttendanceView.tsx` (the legend);
  - `components/AttendanceStatusBadge.tsx`: tone (`mission` success, `substituteDay` neutral) and icon
    (`BriefcaseIcon`, `SwapIcon`);
  - `components/DayDecisionDialog.tsx`: the three types, the replaced date for «بدل», no times for the
    three;
  - `components/DecisionsTable.tsx`: the replaced date on a «بدل» row;
  - `apps/web/src/modules/operations/lib/attendance-view.ts`: the tones of the two statuses;
  - `apps/web/src/platform/localization/i18n.ts`: `attendanceView.status.*`, `attendance.dayStatus.*`,
    `attendance.decision.*` (the three options, the replaced date and its hint) and
    `attendance.decision.type.*`, in both languages. The status words must equal
    `ATTENDANCE_DISPLAY_LABELS` exactly: an API spec reads them.
- Tests, modified:
  - contracts: `hr-attendance.spec.ts` (the status and decision-type lists; the schema accepts the three
    without times, requires `substituteFor` on «بدل» only and refuses it equal to `workDate`);
  - api: `derive-day.spec.ts` (one case per type: status, flag, zero times), `sheet-order.spec.ts`
    (`STATUS_ORDER` covers every status), `period-figures.spec.ts` (a «بدل» day is not expected; a
    mission is expected and attended), `resolve-display-status.spec.ts`, `attendance-quantities.spec.ts`
    (a mission is attended, a «بدل» counts nothing), `attendance-report.spec.ts` (the labels),
    `apps/api/src/modules/operations/crew/attendance-bucket.spec.ts` (the pinned at-work list gains
    `mission`), and `apps/api/tests/integration/hr-attendance.spec.ts` (each type's stored row and its
    daily-sheet status; the 400s for times on the three, «بدل» without or with the same date);
  - web: `view-model.spec.ts` (the counters, plus the missing check that every status is counted),
    `attendance-screens.spec.tsx` (labels, the replaced date, the dialog), `attendance-i18n.spec.ts`
    (both lists read from contracts) and `apps/web/src/modules/operations/lib/attendance-view.spec.ts`.
- Docs: this document, `docs/12-planning/attendance-module-design.md` (the status list) and
  `CHANGELOG.md`.

**PR 3 — the officer API** (§4.2, §4.3, §4.5). It needs PR 2 merged first: it writes `source` and the
three new decision types, which PR 2 adds. **Built:** pull request #909. Beyond the list below, it adds `listingFromOf`
(the listing range's first day as a stored date) in `unsettled.ts` and `syncOfficerGrantOfEmployee` in
`officer-role.ts`, re-syncs on a rehire as well (§4.2, §5), answers `my-groups` with an empty list to a
reader who is not a serving employee login, as `my-days` answers an empty page, writes `source` into
the decision's audit only when it is not null, and refuses with 400 a work date with no calendar day
(a year before 100 or after 9999).

- contracts:
  - `packages/contracts/src/modules/hr-attendance-status-officers.ts`: `STATUS_OFFICER_OUTCOMES`
    (`present`, `absent`, `rest`, `substitute`, `mission`; PR 4 adds `leave`),
    `RecordStatusOfficerOutcomeSchema` with the `present` time bound, `ListStatusOfficerDaysQuerySchema`,
    `StatusOfficerMyGroupDto`, `StatusOfficerDayDto`, `StatusOfficerOutcomeResultDto` (the decision
    variant), `statusOfficerListingFrom(todayYmd)`, and `unsettledDayCount` and `noWorkingHoursCount`
    (`number | null`) on `StatusOfficerGroupDto`;
  - `packages/contracts/src/errors/index.ts`: seven documented codes, the six of §4.5 and
    `STATUS_OFFICER_GROUP_NOT_YOURS` (§4.3).
- api, new under `apps/api/src/modules/hr/attendance/status-officers/`:
  - `unsettled.ts`: `unsettledDays` (§4.3), with its pure helpers exported for the unit spec;
  - `officer-role.ts`: the managed role `hr-status-officer` at `own` scope, `syncOfficerGrants`,
    `reconcileOfficerGrants` and a cache reset for tests, copied from
    `apps/api/src/modules/compliance/folders/reader-role.ts`;
  - `officer.service.ts`: `myGroups`, `myDays` and `record` (§4.5). It builds `employeeCode` and
    `employeeName` from the employee documents `unsettledDays` already loaded: `employee-labels.spec.ts`
    forbids an attendance mapper that names those fields and pins the controllers that use
    `labelFields`, so neither is added;
  - `officer.controller.ts` and `officer.routes.ts` (`buildStatusOfficerDecisionsRouter`).
- api, modified:
  - `status-officers/people.ts`: exports `isServingEmployeeLogin(userId)` and `servingUserIds(userIds)`,
    so the role sync, the per-request check and PR 5's reminder share the serving rule of §0;
  - `status-officers/group.service.ts`: `syncOfficerGrants` after create, after update (the officers
    before and after, so a deactivation is covered) and after delete; the counts in `list()` for active
    groups only, null elsewhere and in the answers of get, create and update; its header comment, which
    says naming an officer grants nothing yet;
  - `status-officers/index.ts`: the new exports;
  - `apps/api/src/modules/hr/attendance/decisions/decision.service.ts`: `create` split into its
    permission and self gate plus `createRecorded` (§4.5);
  - `apps/api/src/modules/hr/hr.module.ts`: `attendanceStatusOfficerPermissions`, a block of its own
    declaring `attendance.decideAsStatusOfficer` with no page, added to `attendancePermissions`; the
    second mount; the two `eventSubscriptions` of §4.2 that re-sync an officer on suspension,
    reinstatement, rehire and account status; the comment saying the officer's key arrives later;
  - `apps/api/src/modules/hr/hr.seed.ts`: `reconcileOfficerGrants()` after `migrateAttendance()`, in a
    try/catch that logs a warning, as `compliance.seed.ts` does. It also restores the role's single key
    after an administrator edits it.
- web:
  - `apps/web/src/modules/hr/status-officers/pages/StatusOfficersPage.tsx`: the two counts beside the
    member count on the group card, when not null and not zero;
  - `apps/web/src/modules/hr/status-officers/components/GroupEditor.tsx`: the preview's count in the
    counted forms, and a preview of nobody in amber (§4.9);
  - `apps/web/src/platform/localization/i18n.ts`: `hr.statusOfficers.unsettledCount` and
    `noWorkingHoursCount`, five-form plural keys (`.one/.two/.few/.many/.other`, read through
    `pluralKey`); PR 1's `card.members` and `preview.count` move to the same form, with a `.none`
    sentence for zero;
  - `apps/web/src/shared/lib/errors.ts`: the `STATUS_OFFICER_*` codes in `FRIENDLY`, in both languages;
  - `apps/web/src/platform/realtime/invalidation-registry.ts`: `['status-officers', 'groups']` on
    `hr.attendanceDayDecision`, so the group cards' counts follow decisions. The group list's key
    alone: a decision changes nothing the editor's preview and people searches show.
- No realtime topic (§6). `realtime-registry.ts` classifies audited entity types, and PR 3 adds none.
- Tests:
  - new `packages/contracts/src/modules/hr-attendance-status-officers.spec.ts`: every outcome accepted
    with a reason; reason length; unknown key; `leave` refused until PR 4; times only on `present`;
    `present` without `inAt`; `inAt` on another Cairo day; `outAt` not after `inAt`; `outAt` at 11:59 on
    the next Cairo day accepted and at 12:01 refused; `substituteFor` required on `substitute`, refused
    elsewhere and refused equal to `workDate`; the query defaults and limits;
    `statusOfficerListingFrom` across a year boundary;
  - new `apps/api/src/modules/hr/attendance/status-officers/unsettled.spec.ts`: the settling rule on a
    stored row, the tiers of the live check, the decision filter (revoke ignored), no pair outside
    employment;
  - new `apps/api/tests/integration/hr-status-officer-decisions.spec.ts`:
    - the role: granted on naming; taken back on removal, deactivation and delete; kept while another
      group names the officer; the reconcile restores a deleted grant and strips an added key (after
      `resetOfficerRoleCache()`, because the role id and its key reset are cached per process and the
      test files run one process each); a suspended officer loses it, and a grant left behind gives an
      empty page and `STATUS_OFFICER_NOT_ELIGIBLE`; reinstatement, account reactivation and a rehire
      that reactivates the login give it back with no reboot;
    - `my-groups` and `my-days`: what is listed (a `noRecord` day, an `absent` day, a day with no stored
      row), what is not (own days, punches, approved and pending leave, an applied or `pendingHr`
      decision, weekend, holiday, no working hours, frozen, future, before the range, uncovered
      employees), a revoked decision's day listed again, the group filter and a foreign group, search,
      order, paging, and `landsPendingHr` per branch;
    - `POST /decisions`: the answer's shape `{ outcome, decision }`; each outcome's stored type, `source`
      and daily-sheet status; `pendingHr` outside
      the window and in HR's queue; the day leaving `my-days`; every refusal code; the 400s; 403
      without the key; a branch-scoped holder not refused for its scope; the audit row; officer
      decisions absent from the review signals;
  - `apps/api/tests/integration/hr-status-officer-groups.spec.ts`: the counts on `GET /groups` (null on
    inactive groups and in get, create and update), and a smoke test of the role grant on save and
    delete;
  - `apps/web/src/shared/lib/errors.spec.ts`: every `STATUS_OFFICER_*` code worded in both languages.
- Pinned counts: `apps/api/src/platform/kernel/page-registry.spec.ts` permissions 351 → 352 and unassigned
  27 → 28, with both test titles, and a comment naming the officer key as unrouted until PR 5. Pages,
  assigned permissions and the per-module page counts do not move. No spec counts managed roles or error
  codes.
- Docs: this document and `CHANGELOG.md`.

**PR 4 — the leave path** (§4.6). Moves no pinned count. **Built:** pull request #915. Beyond the list below, the officer
service checks the type against `typesRecordableFor` itself before calling the leave module, so a type
outside E-9, the wrong gender included, is answered `STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED` with the
reason in its details (none for an unknown type); the leave-types route refuses a reader who is not a
serving employee login as the write does, and lists nothing for a day in the future or before the
listing range either; its query refuses with 400 a date with no calendar day, as the write does.
`recordOnBehalf` also refuses the subject's own leave (403, as `decide` does) and a day still to come,
and `officerLeaveTypeProblem` also names an inactive type. The tests add the step's values to
`packages/contracts/src/events/catalog.spec.ts`, an officer's leave and every approval step's label in
both languages to `leave-request-view.spec.ts`, and, to the integration spec, the two audit rows, an
early return refused, a branch with a longer window, and the leave-types route's 403s and 400s. Its
review moved step 7: a leave for today stays `active` until the nightly job, as any leave approved for
today, and `earlyReturn` refuses a leave a status officer recorded instead, because a leave completed at
once was hidden from the leave form's overlap check, the team calendar and fleet's driver availability
(§4.6 step 7, §5). The same review reworded `STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW` in the setting's
terms, addressed to the officer as the setting's «يبتّ فيها المسؤول» is (§4.10). The final check
before the pull request found the officer's reason shown twice on the leave page, once as the
request's reason and again as the step's comment, so the `officer` step now carries no comment
(§4.6 step 6).

- contracts:
  - `packages/contracts/src/modules/hr-leave.ts`: `LEAVE_APPROVAL_STEP_NAMES` and its type, used by
    `LeaveApprovalStepDto.step` and `LeaveDecidedPayloadV1.step`; `LEAVE_RECORDED_BY` and
    `LeaveRecordedBy`; `recordedBy` on `LeaveRequestDto`;
  - `packages/contracts/src/modules/hr-attendance-status-officers.ts`: the `leave` outcome with
    `leaveTypeId` (required on `leave` only), the leave-types query (`date`) and
    `StatusOfficerLeaveTypeDto { id, code, name }`, and the `leave` variant of the result union;
  - `packages/contracts/src/errors/index.ts`: `STATUS_OFFICER_LEAVE_OUTSIDE_WINDOW` and
    `STATUS_OFFICER_LEAVE_TYPE_NOT_OFFERED`.
- api:
  - `apps/api/src/modules/hr/leave-management/leave-requests/leave-request.service.ts`: the three
    extracted helpers, `recordOnBehalf`, `typesRecordableFor(employee)`, and `validate` calling
    `genderAllows`; the hard-violation refusal and the reservation failure carry the rules broken as
    details, with their messages unchanged; and `earlyReturn` refusing a leave whose `recordedBy` is
    `statusOfficer`;
  - new `apps/api/src/modules/hr/leave-management/leave-requests/officer-leave-types.ts`:
    `officerLeaveTypeProblem` and `genderAllows`;
  - `leave-request.model.ts` and `leave-request.mapper.ts` in the same folder: `recordedBy`, and the
    step type from the shared constant;
  - `status-officers/officer.service.ts`, `officer.controller.ts` and `officer.routes.ts`: the `leave`
    outcome and its result, the two refusals, the race loser's 409 rethrown as
    `STATUS_OFFICER_DAY_SETTLED`, and the route `my-days/:employeeId/leave-types`.
- web: `leave.step.officer` in `apps/web/src/platform/localization/i18n.ts`; the two codes in
  `apps/web/src/shared/lib/errors.ts`; `recordedBy: null` in the fixture of
  `apps/web/src/modules/hr/leave-management/lib/leave-request-view.spec.ts`; and no early return offered
  on a status officer's leave in `apps/web/src/modules/hr/leave-management/pages/LeaveRequestDetailPage.tsx`.
- Tests:
  - api unit: `officer-leave-types.spec.ts` (each E-9 condition, and the waived rule);
  - integration, `hr-status-officer-decisions.spec.ts`: a leave for a past day inside the window (the
    request `completed`, `recordedBy` set, one `officer` approval, the balance consumed, the day
    `onLeave`, the employee notified, the four events in order, no approver notification); a leave for
    today (the same, but `active` with the day reserved and three events; an early return refused; the
    employee's own leave form refused for that day with `overlap`; the leave on the team calendar and
    in `isOnApprovedLeave`); refused outside the window, for an E-9 type, for the wrong gender, with too
    little balance, and over an existing leave including a `completed` one, each with the rule in the
    details and the two new codes; the window refused before the type, and a settled day (409) before
    both; two officers racing on one day leave one request `completed` and one `rejected`, the loser
    answered 409 `STATUS_OFFICER_DAY_SETTLED`, and so does an officer whose request was held until the
    other's leave completed (the re-check counting `completed`); the leave-types list (empty outside
    the window, an uncovered employee refused);
  - `packages/contracts/src/modules/hr-attendance-status-officers.spec.ts`: `leave` accepted with a type
    and the type refused on any other outcome (the PR 3 case refusing `leave` flips); the leave-types
    query; both result variants;
  - `apps/web/src/shared/lib/errors.spec.ts`: the two new codes worded;
  - `apps/api/tests/integration/hr-leave.spec.ts`: `submit` unchanged after the extraction and with the
    details added (its own cases pass).
- Docs: this document, `docs/12-planning/leave-management-design.md` (the officer step and
  `recordedBy`), `docs/02-architecture/event-catalog.md` (a new enum value is added within a version,
  the rule §4.6 relies on), and `CHANGELOG.md`.

**PR 5 — the officer's screen and the reminder** (§4.7, §4.9). It needs PR 3 and PR 4 merged first.
**Built:** pull request #918. Beyond the list below, the dialog checks the form against `RecordStatusOfficerOutcomeSchema`
itself (`formProblems`), so Save is off for any body the server would refuse with 400, a reason over
500 characters included, which has no message of its own; it asks for the leave types only once
«إجازة» is chosen, and a refusal of that list is worded in the field by `refusalText`; and its success
message says «حُفظ الموقف.», «حُفظ الموقف، وسيُرسَل إلى الموارد البشرية للاعتماد.» when the decision's
status is `pendingHr`, or «سُجِّلت الإجازة.». The page exports its query (`statusDaysParams`), which the
form spec tests; bounds «يوم واحد» from the listing range's first day to today; keeps the last page on
screen while the next loads; and shows the pager on any page past the first. Its search box is sized
to its hint (`SEARCH_FITS_TEXT`) and named by `ariaLabel`, the day filter is named beside its box as
the regularizations tab names its dates (the label holds the shared `w-full` box to its own width), and
the filter bar, table and pager sit in one `space-y-4` block, as on the other HR lists; the date,
status, branch and expected-hours columns reuse `attendance.days.date`, `attendance.days.status`,
`attendance.daily.branch` and `attendance.daily.expected`, and the status badge is the default size,
as every status column draws it. A page past the last moves back to the last page
(`statusDaysPageBeyondEnd`, the machines directory's rule), and the pager is hidden while it does. A
saved row leaves the list by the invalidation, not by removing it in place. The dialog's outcome group
is a `role="radiogroup"` named «الموقف» ("Outcome" in English, apart from the status column), a failed
leave-type list is the type field's own `error`, and Cancel, the × and Escape are held while a save
runs, and the fields with them (one disabled `fieldset`; the shared `Dialog`'s × has no disabled
state, so it stays drawn as it is and does nothing). The date, on the page and in the dialog, is a
`<bdi>`, not a `dir="ltr"` span, which scrambled the Arabic one. A day in the address bar that is not
a date, and a group that is not one of the reader's, are ignored rather than asked. The page shows no
counted number, so no plural keys were needed.

- contracts:
  - `packages/contracts/src/modules/hr-attendance.ts`: `HrAttendanceTemplates.StatusOfficerDaysWaiting`;
  - `packages/contracts/src/platform/notification-target.ts`: the `hr/attendanceStatusDecisions` route.
- api:
  - new `apps/api/src/modules/hr/attendance/status-officers/officer-reminder.ts`: the reminder (§4.7),
    with its pure per-officer count (`countsPerOfficer`, by officer employee id), its key
    (`reminderKey`) and its range (`reminderRange`) exported for the unit spec. It reuses what parts 3
    and 4 built and adds no read of its own: `listActive`, `membersOfAll`, `unsettledDays` and
    `listingFromOf`, and for the officers `loginsOfEmployees` then `servingLogins` from `people.ts`, the
    pair the grant sync uses (§4.2), since a group names employees and the notice goes to the active
    login linked to each. `status-officers/index.ts` exports `statusOfficerReminderService`;
  - `apps/api/src/modules/hr/hr.module.ts`: the scheduled task after `absenceNotifySweep`; the page entry
    `{ id: 'hr.attendance-status-decisions', route: '/attendance/status-decisions', sortOrder: 201 }`
    beside `hr.attendance-regularizations` (200; 201 is free), and its id passed to the officer key's
    block;
  - `apps/api/src/modules/hr/hr.seed.ts`: the template, after `MissingCheckout`, with the body of §4.7
    (no counted noun after the number). `ensure` inserts a missing key at every boot, so an existing
    database gains it;
  - `apps/api/src/seed-navigation.ts`: the HR row { «تحديد موقف الموظفين» / "Set Employees' Status",
    `/attendance/status-decisions`, icon `users`, `attendance.decideAsStatusOfficer` } after the
    regularizations row. Not `clipboard`, which the plan first named: the two rows above it wear it,
    and three alike in the collapsed rail cannot be told apart;
  - `apps/api/src/seed-application-sections.ts`: the route in «الحضور والإجازات», after
    `/attendance/regularizations`;
  - `apps/api/src/platform/realtime/realtime-registry.ts`: `hr.attendanceStatusDecisions` in
    `REALTIME_EXCLUDED_ENTITIES`, with its reason. The reminder's `entityRef` is a literal pair the
    registry's completeness spec finds; it names the officer's worklist for the bell, nothing is
    audited under it, and the officer joins no room (§6).

  Both navigation seeds reach an existing database at boot: `syncNavigationCatalog` adds a row whose
  route is missing between its stored neighbours, and `syncApplicationSections` files it in its
  section (`server.ts`). The icon `users` is in the web's icon map (`app-icon.tsx`).
- web:
  - new under `apps/web/src/modules/hr/attendance/`: `pages/StatusDecisionsPage.tsx`,
    `components/StatusDecisionDialog.tsx`, `components/status-decision-form.ts` (the dialog's pure rules:
    which outcomes a row offers, which fields an outcome needs, the form's problems, the request body,
    the departure's day, the refusal's words from its code or its leave-rule details) and
    `components/cairo-instant.ts`;
  - `components/DayDecisionDialog.tsx`: imports the conversion from `cairo-instant.ts`, unchanged
    otherwise;
  - `routes.tsx`: `status-decisions` behind `RequirePermission` on `attendance.decideAsStatusOfficer`,
    after the regularizations route;
  - `api/attendance-api.ts` and `api/attendance-queries.ts`: the four officer calls; the keys
    `attendanceStatusGroups`, `attendanceStatusDays` and `attendanceStatusLeaveTypes`; the days query
    polling every 60 seconds and refetching on focus; the save invalidating the officer days,
    `invalidateDecisions`, the employee period and the leave caches, and the officer days again on a
    409;
  - `apps/web/src/platform/realtime/invalidation-registry.ts`: the officer days in
    `attendanceDaySweep`, for a reader who also holds `attendance.view`;
  - `apps/web/src/platform/localization/i18n.ts`: `attendance.statusDecisions.*` in both languages, with
    the wording of §4.10.
- Tests:
  - new `apps/web/src/modules/hr/attendance/status-decisions.spec.tsx`: a row's columns, the old-day note
    only outside the window, one action per row, the empty state and a page past the last that does not
    show it while days wait, the names of the search box and the day filter, the group filter hidden
    for one group, a day that is not a date and a group that is not the reader's ignored, the Arabic
    date isolated rather than in a `dir="ltr"` box; the dialog with no outcome chosen and its group
    named apart from the status column, «إجازة» only inside the window, the reason required, the
    fields held while a save is in flight; and a source check that the page and dialog call only the
    officer endpoints;
  - new `apps/web/src/modules/hr/attendance/components/status-decision-form.spec.ts`: fields per outcome,
    the form's problems, the body (no times but on «حاضر», never `source`), the departure on the next
    day and refused after 12:00, winter and summer offsets; the refusal's words (an officer code from the
    shared table, `leave.rule.balance` from details in both languages, several rules joined, no details
    falling back to `errorMessage`); one day sent as `from` equal to `to`; «إجازة» offered only when
    `landsPendingHr` is false;
  - new `apps/api/src/modules/hr/attendance/status-officers/officer-reminder.spec.ts`: the per-officer
    count (overlapping groups count a day once; own days, the officer's own employee file, left out;
    non-serving officers left out), the key's shape, the range to yesterday, no send at zero, nothing to
    an officer with no login or one who does not serve, the notice to the officer's login with the
    officer's employee id in its reference, one failure not stopping the rest;
  - new `apps/api/tests/integration/hr-status-officer-reminder.spec.ts`: one notification with the
    template, the count and the link; the count equal to what the officer's page lists up to yesterday;
    none on a second run; own days, a suspended officer, an officer whose login is not active yet, an
    inactive or deleted group, a decided day, a pending leave and today (a day concluded «لا يوجد تسجيل»
    today, which the page lists) not counted; the task listed with its cron;
  - modified: `apps/web/src/modules/hr/attendance/attendance-routes.spec.ts` (paths 11 → 12, guards 8 →
    9, sidebar rows 7 → 8, the row's key equals the guard's, the new files in its sources, the
    notification target resolves to a declared path), `attendance-i18n.spec.ts` (the outcome vocabulary),
    `packages/contracts/src/platform/notification-target.spec.ts` and
    `packages/contracts/src/modules/hr-attendance.spec.ts` (five templates → six).
- Pinned counts:
  - `apps/api/src/platform/kernel/page-registry.spec.ts`: pages 98 → 99, HR pages 45 → 46, assigned
    permissions 324 → 325, unassigned 30 → 29 (permissions stay 354), with the titles, and the comment
    PR 3 added removed;
  - `apps/api/src/seed-navigation.spec.ts`: rows 168 → 169, with a line in its changelog comment, and
    the row's glyph apart from its two neighbours';
  - `apps/api/tests/integration/auth-seed-login.spec.ts`: `SEEDED_APPLICATIONS` 168 → 169 and its
    breakdown (HR 34 → 35), and the routes contain `/attendance/status-decisions`;
  - `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts`: the new page in `EXCLUDED`, with the
    reason of §4.9.

  These are the values with PRs 1–4 merged and main as of «إضافة شخص للكشف», which added two unassigned
  keys after this plan was written (unassigned 28 → 30); if another change lands first, each moves by
  one from whatever it is then. `node scripts/check-page-registry.mjs`, which counts every module, moves
  from 143 pages and 478 of 509 permissions assigned to 144 and 479; the permission matrix does not
  change, as it lists only the platform's keys.
- Docs: this document and `CHANGELOG.md`.

**E-1.** The owner confirmed on 2026-12-14 that a mission counts as an attended day, so PR 2 builds it
that way and nothing waits on it. Changing it later, before the first frozen month holds a mission,
means removing `mission` from both
`ATTENDED_STATUSES` lists (payroll's in `attendance-quantities.ts` and the period figures' copy, which
`period-figures.spec.ts` pins equal) and their tests, and deciding the same for the daily sheet's present
counter and `attendanceBucket`, which group `mission` with present, and for `NOT_EXPECTED`.

## 11. Review

Reviewed on 2026-12-13 with the `design-review` skill, Full preset, by fresh-context reviewers that read
only this document and the files it names.

**Reviewers run.** All nine ran, none by fallback:

- A `egm-zoom-out` (2 Major, 6 Nit);
- B `egm-comprehension` (7 Major, 11 Nit);
- C `egm-design` (2 Blocker, 11 Major, 6 Nit), `egm-structural` (4 Major, 8 Nit), `egm-style`
  (12 Major, 9 Nit);
- D `egm-zoom-out`, given Stage A's findings (5 Major, 5 Nit);
- E `egm-implementation-readiness` (2 Blocker, 5 Major, 4 Nit), `egm-codebase-details` (3 Blocker,
  11 Major, 7 Nit) and `egm-style` (4 Major, 8 Nit), over §10.

Stages A–C were checked by one read-only verifier (20 claims) and Stage E by a second (21 claims), each
told to refute the findings against the code. Their severities were often overstated; the verdicts, not
the reviewers' labels, decided what was done.

**Dropped under (d), contradicting the current code:**

- An exited officer keeps their login: an exit always suspends the login. (The narrower case, a
  suspension that keeps the login, was confirmed in Stage E and fixed; see below.)
- Adding `'officer'` to the leave approval step breaks a consumer: nothing parses the payload strictly.
- The PR 1 editor needs `employee.view` to name employees: true when Stage E read it, already fixed when
  the verifier checked (commit «the status officers editor finds employees through its own search»).
  Recorded as fixed.

**Fixed in this document** (the main ones; the rest were wording):

- An old day was refused with 422 and fell out of view. It now lands `pendingHr` in HR's existing queue,
  and the listing range starts at the first day of the previous month (E-5).
- The leave path is specified from the code: the three helpers extracted from `submit`, the insert at
  `pendingHr` with no chain pin, the re-check counting `completed`, the loser kept `rejected` with a 409
  (not deleted, as an earlier draft said), the events and notifications fired and skipped, and
  completion at once even for today (§4.6, E-8; PR 4's review replaced that last one with an `active`
  leave for today that early return refuses, §10 PR 4).
- An officer's leave is final, like any approved past-day leave; undoing a completed leave is out of
  scope (§9). Leave is offered only inside the direct window, and only types that draw on a balance, do
  not change the employee's status, need no attachment and match the employee's gender (E-9).
- «راحة» would have been invisible: `loadDayInputs` keeps three decision types. PR 2 widens it and the
  live decision.
- The first-wins claims collection added in Stage C was removed in Stage D: the step-6 re-check refuses
  a day already settled, and two saves in the same instant end as for two managers today (E-2).
- `unsettledDays` takes candidates from every (member, date), not only stored rows, so a day the nightly
  compute missed is found; it resolves through `resolveDayStatus`, ignores revokes, uses
  `LEAVE_PENDING_STATUSES`, reads in tiers, and counts no-working-hours from the expectations, not from
  `noSchedule` (§4.3).
- Separation of duty: nobody appoints themselves; the comparison is with the stored group; the manage
  routes need an organization-wide grant (§4.2, §6).
- An officer is a serving employee login (probation, active, on leave), not merely an active login (§0).
- The `present` time bound, which does not exist today, is stated as new and officer-only (§4.5).
- Each refusal has its own code, with 403, 422 and 409 matching the code's error classes (§4.5).
- The daily sheet has no «إجازات ورسمي» counter: «بدل» counts with `offDay` and `mission` with
  present (§4.4).
- `hr.leave.decided` has two consumers, the notification-rule and automation bridges; adding a step
  value is additive, so the payload keeps version 1 (§4.6).
- Officer decisions are kept out of the review signals in `countByDecider` (§4.4).
- No realtime topic for officers: an own-scope grant joins no room; the page refetches (§6).
- The officer key arrives with no page in PR 3, and the page with its route in PR 5 (§4.2).
- §10 names every file, test and pinned count per PR, and the documentation each PR updates; the
  leave path is a PR of its own.
- E-1's reach is stated in full: two `ATTENDED_STATUSES` lists, `attendanceBucket`, the sheet's present
  counter and `NOT_EXPECTED`.
- Interface strings are given in Arabic and English (§4.10).

**Fixed in the code of PR 1**, found by the review:

- The include and exclude pickers called `/hr/employees` under `employee.view` at the holder's own
  scope; they now search through `GET /hr/attendance/status-officers/employees`.
- A suspended employee whose login was kept could be named an officer; the picker and the save now
  refuse anyone who is not serving.
- The self-appointment rule refused every save of a group that named the caller; it now refuses only a
  save that adds the caller.

**Plan check of §10 parts 3–5.** After Stage E, the plan for PRs 3, 4 and 5 was rewritten from the code
by three read-only mappers, one per PR, and a fourth agent criticised their plans against each other and
the code. Its findings, each checked against the code before it was applied:

- Nothing gave an officer the grant back after a reinstatement; §4.2 now subscribes to
  `hr.employee.actionApplied` and `platform.user.statusChanged` (not `hr.employee.statusChanged`, which
  fires before the save).
- The leave rules refuse with an English sentence and no details, so the dialog could not word them;
  the refusals now carry the rules as details, and the race loser's generic 409 becomes
  `STATUS_OFFICER_DAY_SETTLED`. The two officer-only leave refusals got codes.
- `POST /decisions` answers a union declared in PR 3, so PR 4 adds a variant instead of changing a type.
- PR 5 moves the page registry counts (it declares the page); the batch serving check is PR 3's.
- The reconcile test needs the role cache reset first.

**Contested:** none.

**Accepted** (true, recorded, nothing changed):

- The first days after release send an unsized backlog into HR's old-day queue (§5).
- This module copies Compliance's people picker and managed-role pattern; a shared platform piece is a
  refactor of its own (§9).
- Two holders of the settings key can still appoint each other; the rule is a deterrent backed by the
  audit of every group change (§4.2).
- `decideOnChain` already emits step values outside the declared enum (`'0'`, `'1'`, …); a separate,
  pre-existing gap, not this design's.
- A suspended member's no-punch days are listed, as the daily sheet lists them; neither attendance nor
  payroll knows suspension periods (§5).

**Declined:** the remaining Nits on wording, quoting and numbering that the fixes did not already cover.

**Escalated to the owner:** E-1, whether «مأمورية» counts as an attended day for payroll; asked on
2026-12-13 with the recommendation "yes", confirmed on 2026-12-14 («تمام للأتنين»).

**Open:** none.

## 12. What the owner is told

After the review, in Arabic: what the review changed, and the defaults in §1.4 he may want to change.
E-1 came first, because payroll cannot change it after a month with a mission is frozen. He was told on
2026-12-13 and confirmed E-1 on 2026-12-14; the other defaults in §1.4 stand until he asks to change
one. From part 4's review he is also asked whether a refusal of an officer's «إجازة» may say that the
employee is suspended, on probation, short of service or has a scheduled exit (§6); until he answers,
it says so, as the leave form does.
