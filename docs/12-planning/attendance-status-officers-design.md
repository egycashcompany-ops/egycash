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
- **Asked on 2026-12-13, not yet answered:** E-1, whether «مأمورية» counts as an attended day.

His words are quoted from his messages in the Claude Code session of 2026-12-13. In this document «»
marks his words or Arabic interface text, and nothing else.

## 0. Terms

| Term | Meaning |
|---|---|
| **group** | «مجموعة». A named set of employees with one or more officers. Its members are chosen by a **filter**, plus an **include** list, minus an **exclude** list (§4.1). A group is **live** until it is deleted (soft delete), and **active** while its `isActive` switch is on. Only a live, active group selects anybody or gives anybody authority. |
| **officer** | «مسؤول المواقف» (the interface label; the managed role's name is «مسؤول مواقف الحضور», §4.2). A user who is named on at least one live, active group **and** is an active employee login: the account is active and is linked to an employee whose status is one of `EMPLOYED_STATUSES` (`packages/contracts/src/modules/hr-employee.ts`). |
| **member** | An employee in one of `EMPLOYED_STATUSES` whom a live, active group selects **today**. Membership is computed when it is read and never stored. A new hire who matches is a member from the next request. An employee who moves to another branch is settled from then on by the new group's officers, including the days before the move. An employee who exits leaves every officer's list. |
| **day status** | The value of `AttendanceDayStatus` for one employee-day (`present`, `noRecord`, `onLeave`, …). §2 explains the stored status and the shown status. |
| **decision** | A row in `hr_attendance_day_decisions`: a person's judgement about one employee-day (§2). |
| **outcome** | What an officer records for an unsettled day: one of the six in §4.4. Five are recorded as decisions, «إجازة» as a leave request. |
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
| E-1 | **«مأمورية» counts as an attended day for payroll** (`attendedDays` 1, worked minutes 0), like `checkedIn`. | The employee worked for the company that day. Counting it as nothing would take a per-attended-day allowance from someone who was working. | `ATTENDED_STATUSES`. Payroll refuses to change that list once a month is frozen, because it would re-price paid payslips (`attendance-quantities.ts`). So this must be settled before the first frozen month holds a mission. **Asked on 2026-12-13.** |
| E-2 | **An officer's outcome never replaces another outcome or a decision.** An officer is refused a day that already has one (§4.5 step 4). Two outcomes saved in the same instant both land, and the newer one is in force, as for two managers today; both are audited. HR and managers keep the existing rule, in which the newest decision wins, so HR can still overrule an officer. | Several officers can cover one employee (E-3). Without the re-check, the second of them would silently overwrite the first. HR keeping the last word is the approved «HR keeps deciding days from the daily sheet». | The step-4 re-check in §4.5. |
| E-3 | **One employee can be in several groups.** Any officer of any of those groups may settle the day. | Groups by department and groups by manager overlap. Refusing overlap would make HR design groups around the software. | The group save; nothing stored. |
| E-4 | **An officer must be an active employee login.** Saving a group refuses anyone else, and every officer request checks it again (§4.2). | A user with no employee record cannot be told apart from a service account, and an officer is accountable by name. | The two checks. |
| E-5 | **An officer may settle any unsettled day in the listing range, but «إجازة» only inside the direct window.** Inside the window every outcome takes effect at once. On an older day the five decision outcomes wait for HR, as any decision does today; «إجازة» is not offered, and HR or the employee files that leave on the leave form (§4.5, §4.6). | This is the approved «a day older than the window waits for HR». Refusing older days would leave them visible to nobody. A leave filed on the normal route for an older day is refused by most leave types' backdate limit (`backdateDays`, 0 for annual leave), so offering it would only produce refusals. | The listing range; older-day leave needs a backdate rule for the normal route. |
| E-6 | **People with no working hours set («لا يوجد جدول») are not listed.** The group card and the preview say how many members have none (§4.8, §4.9). | No hours means nobody expected them, so "did not punch" says nothing. HR closes that gap on «ساعات العمل». | The unsettled rule (§4.3). |
| E-7 | **«بدل» needs the date it replaces, and that date must differ from the day itself.** It is not checked against the calendar or any balance. | D-SO-3 says no balance yet. Checking that the replaced day was really worked would require that balance. | The outcome schema. |
| E-8 | **An officer's «إجازة» is final once recorded**, as any approved leave on a past day is today (§2). A wrong one is corrected by HR with the existing balance adjustment; the day stays a leave day. | Undoing it would need a reversal that payroll reads: the leave ledger is append-only, and payroll reads only its `consume` entries when a month is frozen. Building that is a change to leave and payroll, not to this feature. | The leave module and payroll's leave read, designed with them (§9). |
| E-9 | **The officer is offered only leave types that draw on a balance and do not change the employee's status**, besides the attachment and gender rules (§4.3). | D-SO-2 is a day off deducted from the balance. Types such as maternity or Hajj are limited per service and change the employee's status, which a one-day settlement must not trigger. | The leave-types filter. |

## 2. What exists today

All paths are from the repository root.

- **Day status.** `computeDay` stores one row per employee per date in `hr_attendance_days`
  (`apps/api/src/modules/hr/attendance/day-records/day-record.service.ts`), derived by `deriveDay`
  (`apps/api/src/modules/hr/attendance/day-records/derive-day.ts`). `deriveDay` checks, in this order:
  1. not employed;
  2. a leave request in a covering status (`approved`, `active`, `completed`: `COVERING_LEAVE_STATUSES`
     in `day-inputs.ts`) → `onLeave`;
  3. holiday → `holiday`;
  4. weekend → `weekend`;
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
    hour leaves the previous day's no-shows without rows. The sheet still shows them «لا يوجد تسجيل».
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
  - It is refused when it starts more than the type's `backdateDays` in the past (0 for annual leave).
  - `submit` inserts the request in a status that does not cover a day, reserves the balance
    atomically, re-checks overlap and the yearly maximum, and deletes its own row if it loses that
    re-check.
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
| Two officers on one day are kept apart by the step-4 re-check. | A claims collection with a unique index per employee-day. | Once an outcome is committed, the re-check refuses the next one. Only two writes in the same instant get past it, and each pair ends in a state the system already accepts: two decisions (the newest is in force), a leave and a decision (leave wins in `deriveDay`), or two leaves (`submit`'s insert-then-recheck refuses one). A claim would add a collection, compensating deletes and staleness rules to save that instant. |

## 4. Design

### 4.1 Groups

**Collection** `hr_attendance_status_officer_groups`, with the platform's base fields (`baseFields`:
audit stamps and soft delete) and optimistic concurrency on the version:

| Field | Type | Rule |
|---|---|---|
| `name` | string | 2–120 characters. Unique among live groups, compared after `foldOrgUnitName` (spacing and Arabic letter variants folded). |
| `nameKey` | string | The folded name, for the unique index. |
| `officerUserIds` | ObjectId[] | 1–20 user ids, distinct, each an active employee login at save time (E-4). A save may not add the caller (§4.2). |
| `filter.branchIds` | ObjectId[] | Branches. |
| `filter.departmentIds` | ObjectId[] | Department rows. Widened when read to the same company department in every branch. |
| `filter.sectionIds` | ObjectId[] | Section rows. Widened the same way. |
| `filter.jobTitleIds` | ObjectId[] | Job titles. |
| `filter.managerIds` | ObjectId[] | Direct managers, as user ids (`employment.managerId`). |
| `includeEmployeeIds` | ObjectId[] | Named employees, added whatever the filter says. At most 500. |
| `excludeEmployeeIds` | ObjectId[] | Named employees, removed whatever the filter or the include list says. At most 500. |
| `isActive` | boolean | An inactive group selects nobody and gives nobody authority. |

Each criterion holds at most 200 ids. Indexes: `{ officerUserIds: 1, isActive: 1, isDeleted: 1 }` for
"my groups", and a unique partial index on `nameKey` among live rows.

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

`membersOf(group)` runs that query. `groupsCovering(employeeId, groups)` runs the **same** query
narrowed by `_id`, one read per group, so the officer's list and the write check cannot disagree.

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
| `GET /people?search=` | Searches active employee logins by name or username: user id, name, username and whether the login is active. The officer and manager pickers use it. |

Every write is audited under entity `hr/attendanceStatusOfficerGroup` with a diff of the fields.

### 4.2 Permissions, and who sees what

Two new keys, declared in `hr.module.ts`:

| Key | Page | Route | Opens | Arrives in |
|---|---|---|---|---|
| `attendance.manageStatusOfficers` («إدارة مسؤولي المواقف» / "Manage status officers") | `hr.status-officers` | `/hr-settings/status-officers` | The settings tab. | PR 1 |
| `attendance.decideAsStatusOfficer` («تحديد موقف الموظفين» / "Set employees' status") | `hr.attendance-status-decisions` | `/attendance/status-decisions` | The officer API, and from PR 5 the page and its sidebar row. | PR 3 |

**The officer key is meant to come only from the module.** It is the only key of a managed role,
`hr-status-officer` («مسؤول مواقف الحضور» / "Attendance status officer"), which the module grants and
takes back, as Compliance does for its reader. An administrator can still edit the role on the roles
screen; the boot restores its single key. `officer-role.ts` provides:

- `syncOfficerGrants(userIds)`, run after every group write for the officers named before and after the
  write. A user who is an officer (§0: named on a live, active group and an active employee login) gets
  the role at `own` scope. Any other user loses the module's `own` grant of it. A removal is re-checked
  after it lands, against a racing write. The sync never fails the group write; the boot repairs what
  it missed.
- `reconcileOfficerGrants()`, run at boot from the HR seed. It covers everyone on a group plus everyone
  holding the module's grant.

**The key opens the page; the groups decide what is on it.** Every officer request checks again that
the caller is an active employee login, and asks the groups which employees they cover. It never relies
on the key's scope. A grant left behind (an employee suspended since the last sync) therefore shows an
empty page and refuses every write.

**Nobody appoints themselves.** A group save that adds the caller as an officer is refused
(`STATUS_OFFICER_SELF_APPOINTMENT`). Another holder of the settings key must do it. Without this rule,
the settings key alone would let its holder decide attendance and approve leave, which the separation of
`attendance.decide` and `attendance.decideApprove` exists to prevent.

- The rule compares with the stored group: a holder whom another holder named can still rename,
  re-filter or deactivate that group.
- Two holders can still name each other. The rule is a deterrent that the audit of every group change
  backs, not a separation of duty.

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
2. no decision for (M, D) is `applied` or `pendingHr`;
3. no leave request of M covering D is waiting for approval;
4. D is not frozen.

On top of that, a reader never sees their own days: an officer who is also a member of their own group
does not get their own rows (nobody settles their own day). The counts in §4.7 and §4.8 follow the same
rule for each officer; the per-group count shown to HR includes every member.

Why this set:

- `noRecord` is what an expected no-show becomes after the shift ends with `countAbsence` off; `absent`
  is the same day with it on.
- Leave, holiday, weekend, `noSchedule` (E-6), `pending` (the shift is not over) and every status with a
  punch are left out.
- An `absent` that a manager decided is left out by rule 2, and so is a day waiting in HR's queue.
- A day with a leave waiting for approval already has an answer on its way (rule 3).

**One function** computes the set for every reader: `unsettledDays(memberIds, from, to)` in
`status-officers/unsettled.ts`. The officer's page, the HR counts and the reminder all call it.

1. **Candidates.** Every (member, date) in the range, less those with a stored row that settles it.
   One indexed read of `hr_attendance_days` (`ux_employee_workDate`) for the members and the range,
   projected to `employeeId`, `workDate`, `status` and `frozenAt`, finds them: a row is settling when it
   is frozen or its status is anything but `pending`, `absent`, `dayOff` or `noRecord`. A pair with no
   row stays a candidate, so a day the nightly compute missed is still found. A frozen day always has a
   row, because freezing computes every employee-day of the month (§2).
2. **Live check.** `loadDayInputs` for the candidates' employees over the candidates' dates in one
   batch, then `deriveDay` and `resolveDayStatus` per candidate. This is the resolution the daily sheet
   uses, so a punch, a leave or a decision that arrived since the nightly compute is seen, and the page
   and the sheet cannot disagree about a day.
3. **Rules 2 and 3.** One read of decisions (`applied` or `pendingHr`) for the candidate days, and one
   read of leave requests waiting for approval that overlap the range.

It returns the unsettled (member, date) pairs and, for today, how many members derived `noSchedule`.

**Cost.** The company has about 1,755 employees, about 1,300 in the largest branch (comments in
`day-record.service.ts`). One officer of a company-wide group reads:

- one projected read over at most 1,755 members × about 60 days;
- the live check of the candidates: each member's today, which is the daily sheet's own load for one
  day, and the past no-punch days, typically a small share. After a missed nightly compute the
  candidates include that whole day, which is the work the sheet does to show it.

The HR list and the reminder call the function once over the union of all live, active groups' members
and split the result by group and by officer. They do not call it per group.

**Read path.** Under `attendance.decideAsStatusOfficer`:

- `GET /hr/attendance/status-officers/my-groups` returns the reader's live, active groups (id, name,
  member count), for the page's group filter.
- `GET /hr/attendance/status-officers/my-days` takes `from` and `to` (clamped to the listing range),
  `groupId` (optional, one of the reader's), `search`, `page` and `pageSize`. Each row is one (member,
  date):
  - employee id, code and name;
  - branch, department, section and job title names;
  - the date and the derived day status;
  - the expected start and end;
  - whether the date is inside the direct window (otherwise the outcome will wait for HR).
- Rows are sorted by date, newest first, then by employee code.
- `GET /hr/attendance/status-officers/my-days/:employeeId/leave-types?date=` lists the leave types the
  dialog may offer for that employee and date: active, drawing on a balance
  (`leaveTypeService.resolveBalanceTypeId` is not null), not changing the employee's status
  (`affectsEmployeeStatus` false), no attachment required, and matching the employee's gender (E-9).
  The filtering happens on the server, so the officer is never sent the gender. It answers an empty list
  for a date outside the direct window (E-5), and refuses an employee the reader does not cover.

### 4.4 The outcomes

| Outcome | Recorded as | Day status | Payroll |
|---|---|---|---|
| «حاضر» (present) | decision `markPresent` with `inAt`, optional `outAt` | derived from the times (`checkedIn`, `present`, `late`, …) | attended |
| «غياب بدون إذن» (unexcused absence) | decision `markAbsent` | `absent` | absent (deducted) |
| «راحة» (rest day) | **new** decision `markRest` | `dayOff` («يوم راحة») | none |
| «بدل» (substitute day) | **new** decision `markSubstitute` with **new** field `substituteFor` (a date) | **new** `substituteDay` («بدل») | none |
| «مأمورية» (mission) | **new** decision `markMission` | **new** `mission` («مأمورية») | attended (E-1) |
| «إجازة» (leave) | a leave request (§4.6) | `onLeave` | leave |

**Derivation.** The decision step of `deriveDay` (step 5 in §2) gains three branches beside
`markAbsent`. Each returns at once with the `overriddenByManager` flag and zero times, as `markAbsent`
does. They sit after leave, holiday and weekend, so a decision never overrides those.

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

**The rest of the places that list statuses** gain `substituteDay` and `mission`. Most are
`Record<AttendanceDayStatus, …>` tables, which the compiler finds. The others known to the author:

- **contracts:**
  - `ATTENDANCE_DAY_STATUSES`, `ATTENDANCE_DISPLAY_STATUSES` and `ATTENDANCE_DISPLAY_LABELS` («بدل» /
    "Substitute day", «مأمورية» / "Mission");
  - `displayStatusOf` (both shown as stored);
  - `ATTENDANCE_DECISION_TYPES` (+ `markRest`, `markSubstitute`, `markMission`);
  - `attendanceBucket` in `operations.ts` (`substituteDay` → `notScheduled`, `mission` → `present`).
- **api:**
  - `ATTENDED_STATUSES` (+ `mission`);
  - the sheet order (`sheet-order.ts`), the CSV labels (`attendance-report.ts`) and
    `period-figures.ts`;
  - the decision model's new fields `substituteFor` and `source` (§4.5).
- **web:**
  - `AttendanceStatusBadge` tone and icon;
  - the view-model and view types;
  - the daily sheet's counter groups: `mission` counts with present, `substituteDay` with the
    holidays-and-leave group («إجازات ورسمي»);
  - the decision type labels in HR's decisions list;
  - i18n in both languages;
  - the operations attendance view.

`CreateAttendanceDecisionSchema` (the manager and HR endpoint) gains `markRest`, `markSubstitute` (with
`substituteFor`) and `markMission`, so HR and managers can record every outcome an officer can,
including on an officer's own day. Revoke keeps its own route. HR sees officer decisions in its decisions
list with the new labels, and can revoke them there.

The decision-review signals (`decision.service.ts`, the per-decider weekly threshold) leave out decisions
whose `source` is `statusOfficer`: settling days is an officer's whole job, and counting it would flag
every busy officer.

### 4.5 Recording an outcome

`POST /hr/attendance/status-officers/decisions`, under `attendance.decideAsStatusOfficer`. Body:

| Field | Rule |
|---|---|
| `employeeId`, `workDate` | Required. |
| `outcome` | `present` \| `absent` \| `rest` \| `substitute` \| `mission` \| `leave`. |
| `inAt`, `outAt` | `present` only. `inAt` is required and falls on `workDate`. `outAt` is optional, after `inAt`, and no later than 12:00 on the day after `workDate`. This bound is new and applies to this path only. |
| `substituteFor` | `substitute` only: required, a date different from `workDate` (E-7). |
| `leaveTypeId` | `leave` only: required, and `workDate` must be inside the direct window (§4.6, E-5). |
| `reason` | 3–500 characters, always required. |

The service checks, in this order:

1. **Caller:** an active employee login (E-4). Otherwise 403.
2. **Authority:** at least one of the caller's live, active groups covers the employee
   (`groupsCovering`). Otherwise 403.
3. **Self:** the caller is not the employee (`decideProblem`, the same message as today).
4. **Day:** not in the future and not frozen (`dayProblem`), inside the listing range, and still
   unsettled by §4.3. Otherwise 409 «اليوم له موقف بالفعل» / "This day already has a status". This
   catches a punch, a leave or a decision that arrived since the page was loaded, including another
   officer's outcome.
5. **Write:**
   - every outcome but `leave` goes through `decisionService.createRecorded(...)`. The current
     `create` is split: `createRecorded` is its write (status by the direct window, audit with action
     `attendanceDecision`, the `overrodePunch` flag, `computeDay`) without the `attendance.decide`
     check. The decision is stored with `source: 'statusOfficer'`. Inside the direct window it is
     `applied`; on an older day it is `pendingHr` and goes to HR's existing queue (E-5);
   - `leave` goes through §4.6.

**Two outcomes on one day.** Step 4 refuses a day that already has an outcome, so a second officer who
loaded the page earlier gets the 409 «اليوم له موقف بالفعل». Two saves in the same instant can both pass
step 4; they end as for two managers today (E-2, §3.1), and both are audited.

**HR and managers are not bound by step 4** (E-2). A manager or HR decision made after an officer's
replaces it under the existing newest-wins rule.

**Undoing an outcome.** Officers do not undo outcomes in this design (§9). HR revokes an officer's
decision in its decisions list, which makes the day unsettled again. An officer's leave is final (E-8).

### 4.6 «إجازة» as a real leave

One new method in the leave module. The officer service calls it; the leave module does not import the
officer module.

**`leaveRequestService.recordOnBehalf(ctx, { employeeId, typeId, date, reason, recordedBy })`**, called
only for a date inside the direct window (E-5):

1. Loads the employee and the active leave type. Refuses a type outside E-9: one that requires an
   attachment (its gate needs a certificate the officer does not have), draws on no balance, or changes
   the employee's status.
2. Computes the one-day span `[date, date]`, full day, and its countable days.
3. Runs `validate`. Every hard violation refuses, except `backdate`: the officer settles past days by
   design, and the direct window replaces that limit. Balance, overlap, countable days, probation,
   gender, the yearly maximum and a pending exit all still apply. Soft rules do not block, as for HR
   filing on someone's behalf.
4. Creates, reserves and re-checks through `submit`'s own internals: the row is inserted in a status that
   does not cover a day, the balance is reserved atomically, and overlap and the yearly maximum are
   re-checked after the insert. A loser deletes its row, exactly as `submit` does.
5. Records one approval with step `'officer'`, the officer as decider and the reason as comment, then
   approves. As `decide`'s catch-up does, the request becomes `active` and `completed`,
   `hr.leave.started` recomputes the day to `onLeave`, and the reserved days move to consumed. The
   employee is notified with the existing leave approval template.

The request stores `recordedBy: 'statusOfficer'`. Audit is under `hr/leaveRequest`, as for any leave.
Like any approved past-day leave, it cannot be undone afterwards (E-8).

The approval step enum gains `'officer'` in the model, `LeaveApprovalStepDto` and the
`LeaveDecidedPayloadV1` event payload, with the label «مسؤول المواقف» / "Status officer" on the leave
detail page. The only consumer of the event is the notification-rule bridge, which reads it without a
strict schema, so the payload keeps its version. `pendingStep` never takes `'officer'`.

The dialog offers «إجازة» only on a row inside the direct window, with the leave types from
`my-days/:employeeId/leave-types` (§4.3). A refusal from the
server is shown in the dialog with the same messages the leave form uses. A message can say that the
balance is not enough; the officer is the approver of this leave, as a manager approving one is.

### 4.7 The morning notification

A scheduled job `hr.attendance.statusOfficerReminder`, cron `20 6 * * *` UTC (08:20 Cairo in winter,
09:20 in summer). It runs after the nightly compute and the absence notices (`10 6 * * *` UTC).

- It calls `unsettledDays` once over the union of all live, active groups' members, from the start of
  the listing range to **yesterday**. Today's shifts may not have ended.
- For each officer, it counts the days of the members their groups cover, without their own days.
- When the count is above zero, it sends one in-app notification with template
  `hr.attendance.statusOfficerDaysWaiting`, linking to `/attendance/status-decisions`.
- The idempotency key is `hr.attendance.statusOfficerDaysWaiting:<userId>:<Cairo date>`, so a retry
  sends nothing twice.
- One officer's failure is logged and does not stop the rest.
- The template is seeded with the others in `hr.seed.ts`, in-app channel only.

### 4.8 What HR sees

- On the settings tab, from PR 3, each group's card shows its **unsettled count** over the listing range
  up to yesterday, and how many of its members have no working hours (E-6). HR sees which groups, and so
  which officers, are behind.
- On the daily sheet an unsettled day shows «لا يوجد تسجيل», as before (D-SO-4), and HR can still decide
  it.
- Officer decisions appear in HR's decisions list with the new type labels; HR revokes them there.
  Officer leaves appear among leave requests, with the step «مسؤول المواقف» (§4.6).

### 4.9 Screens

**Settings tab «مسؤولو المواقف»** (`/hr-settings/status-officers`), in the attendance group of
`HR_SETTINGS_HUB`, after «ساعات العمل».

- It follows the HR settings screens (`NotificationRulesPage` for the card list): a breadcrumb back to
  «الإعدادات», «مجموعة جديدة» in the header, then one card per group.
- A card shows the name, an active or stopped badge, the officers' names and the member count; from
  PR 3 also the unsettled and no-working-hours counts. It has Edit and Delete; Delete asks first.
- The editor is a dialog with:
  - the name;
  - the officers (a people picker of active employee logins);
  - the filter: branches, company departments and sections (one choice per company unit, as the
    employees list shows them), job titles, and direct managers (the people picker);
  - the employees added by name and the employees excluded by name (the employee picker);
  - an active switch;
  - a preview: how many employees the group covers, and the first names.

**Officer page «تحديد موقف الموظفين»** (`/attendance/status-decisions`), a sidebar row in «الحضور
والإجازات» on `attendance.decideAsStatusOfficer`, from PR 5.

- A table of unsettled days: date, code, name, department / section, job title, branch, the status
  badge and the expected hours. A row outside the direct window says its outcome will wait for HR.
- Filters: one day or the whole range, group, and search.
- Each row has «تحديد الموقف». An empty state says nothing is waiting.

**The dialog** has the outcomes as a radio group («إجازة» only inside the direct window); the fields the chosen outcome needs (arrival and
departure times, the replaced date, the leave type); the mandatory reason; Save and Cancel. A refusal
from the server is shown in the dialog. On success the row leaves the list.

### 4.10 Interface strings

| Where | Arabic | English |
|---|---|---|
| Settings tab | مسؤولو المواقف | Status officers |
| Officer page and sidebar row | تحديد موقف الموظفين | Set employees' status |
| Row action and dialog title | تحديد الموقف | Set status |
| New group | مجموعة جديدة | New group |
| Interface label of an officer | مسؤول المواقف | Status officer |
| Managed role | مسؤول مواقف الحضور | Attendance status officer |
| Outcomes | حاضر · غياب بدون إذن · راحة · بدل · إجازة · مأمورية | Present · Unexcused absence · Rest day · Substitute day · Leave · Mission |
| Day already settled (409) | اليوم له موقف بالفعل | This day already has a status |
| Self-appointment refused | لا يمكنك تعيين نفسك مسؤول مواقف | You cannot make yourself a status officer |
| Older day note | سيُرسَل إلى الموارد البشرية للاعتماد | Will be sent to HR for approval |
| Morning notification | لديك {{count}} يوم بدون موقف لموظفيك — حدّد موقفهم | {{count}} days of your employees have no status — set them |
| Leave approval step | مسؤول المواقف | Status officer |

## 5. Failure modes and edge cases

| Case | What happens | Handled by |
|---|---|---|
| An officer is removed from every group | `syncOfficerGrants` takes the role back; the sidebar row disappears on their next request. Their outcomes stay, with their name. | §4.2 |
| An officer is suspended or exits | An exit always suspends the login (`employee-action.service.ts`), so the officer cannot sign in. A suspension that keeps the login leaves the role until the next sync, but every officer request checks the active employee login and refuses. | §4.2, §4.5 step 1 |
| A group is deactivated or deleted | Its officers lose the role unless another group names them. Its members are no longer covered by it. | §4.2 |
| A punch, leave or decision arrives after the page loaded | The write re-checks §4.3 and answers 409. | §4.5 step 4 |
| Two officers, or two outcomes, on one day | The second is refused by the re-check. Two saves in the same instant both land; the newer decision is in force, a leave beats a decision, and of two leaves `submit` keeps one. | §4.5 step 4, §3.1 |
| A manager or HR decides a day an officer already settled | The newer decision wins, as today (E-2). | §4.5 |
| A leave is approved through the normal flow after an officer's «راحة» | Leave comes before decisions in `deriveDay`, so the day becomes `onLeave`. The decision stays recorded and has no effect, as for any decision on a leave day. | existing order |
| An officer records «إجازة» by mistake | It stands, as any approved past-day leave does; HR corrects the balance with the existing adjustment. | E-8 |
| A day older than the direct window | A decision outcome is stored waiting for HR; «إجازة» is not offered. | §4.5, E-5 |
| The nightly compute missed a day | The day has no stored row; it is still a candidate and is listed. | §4.3 step 1 |
| The first days after release | The listing range opens on up to about six weeks of unsettled history at once, and most of it is older than the direct window, so it lands in HR's old-day queue. The volume is not known before release; the unsettled counts on the group cards (§4.8) show it to HR first. | accepted |
| The employee is a member of their own officer's group and is that officer | Their own rows are not listed, and the write refuses them. Another officer, a manager or HR settles them, with any outcome (§4.4). | §4.3, §4.5 step 3 |
| `countAbsence` is switched on later | Newly derived days read `absent` instead of `noRecord`; rule 1 covers both, through the same `resolveDayStatus` the sheet uses. Undecided days are then deducted, which is that setting's purpose. | §4.3 rule 1 |
| The direct window differs per branch | Each employee's window is resolved for their branch; the row says whether its outcome waits for HR. | §4.3 |
| A payroll month is frozen | Its days are neither listed nor writable. | §4.3 rule 4, `dayProblem` |
| A settings-key holder with a branch-scoped grant | The tab shows, and every request answers 403 with the reason. | §4.2, §6 |

## 6. Security

- Every officer route is behind `authenticate` plus the officer key. The authority is the caller check
  and the group check inside the service, on every read and write. An employee outside the caller's
  groups is a 403 on write and absent from reads.
- Every settings route, reads included, needs the settings key **at organization scope**, as
  notification rules require for their writes, their check and their audience options. A group resolves
  members company-wide, the preview names them, and the people search lists every employee login, so a
  branch-scoped holder could otherwise read or write beyond their branch.
- The settings key is a power over who decides attendance and who approves one-day leave. Its holder
  cannot name themselves (§4.2), and every group change is audited with the officers before and after.
- The managed role carries only `attendance.decideAsStatusOfficer`, at `own` scope. It grants no
  `attendance.view`, no `attendance.decide` and no leave key.
- An officer sees, for members of their groups only: name and employee code; branch, department,
  section and job title; the date, the day status and the expected hours. They do not see punch times,
  locations or photos, pay, balance figures, or the employee file (gender, national id, contact details
  and the like). A leave refusal can say the balance is not enough (§4.6).
- The officer key is classified in `realtime-registry.ts`; the group topic joins on the settings key.
  Neither key goes on the `svc.attendance` integration role.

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
  - `seed-navigation.spec.ts` page documentation;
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
Every PR also updates this document's status lines and `CHANGELOG.md`; no other document lists these
permissions, statuses or decision types today. A "page entry" below is a page declared in a module's
`pages` (as `hr.module.ts` declares HR's); a "screen" is what the browser shows.

**PR 1 — groups and the settings tab** (§4.1, §4.2, §4.9).

- contracts: `hr-attendance-status-officers.ts` (group schemas and DTOs); the hub tab
  `status-officers` in the hub's `attendance` section, on the permission
  `attendance.manageStatusOfficers` (`platform/navigation-hubs.ts`).
- api, `apps/api/src/modules/hr/attendance/status-officers/`: `group.model.ts`, `group.repository.ts`,
  `group.service.ts`, `group.routes.ts`, `group.controller.ts`, `members.ts`, `people.ts`.
- api, elsewhere:
  - in `hr.module.ts`: the settings permission, the page entry `hr.status-officers` and the router
    mount;
  - `go-live/status-officer-grants.ts` and its call in `server.ts`;
  - the group topic `hr.attendanceStatusOfficerGroup` on the settings permission
    (`platform/realtime/realtime-registry.ts`);
  - the member count in `employee.repository.ts` (`countForAudience`);
  - the new collection's rows in the workforce reset (`workforce-reset/targets.ts`,
    `employee-name-copies.ts`).
- web: `apps/web/src/modules/hr/status-officers/` (screen, editor, people picker, API client);
  `SETTINGS_SCREENS`; i18n; the invalidation registry row.
- No officer permission, role, page entry or screen yet: a group grants nothing until PR 3.

**PR 2 — the three decision types and two day statuses** (§4.4).

- contracts: `ATTENDANCE_DECISION_TYPES`, `ATTENDANCE_DAY_STATUSES`, `ATTENDANCE_DISPLAY_STATUSES`,
  `ATTENDANCE_DISPLAY_LABELS`, `displayStatusOf` and `attendanceBucket`; `CreateAttendanceDecisionSchema`
  gains the three types.
- api: `deriveDay`, `day-inputs.ts`, `live-decision.ts`, `ATTENDED_STATUSES`, `attendance-report.ts`,
  `sheet-order.ts` and `period-figures.ts`; the decision fields `substituteFor` and `source`; the rest
  of the lists in §4.4.
- web: the status badge, view model, sheet counters, decision type labels, the three new types in the
  decision dialog HR and managers use, and i18n.

**PR 3 — the officer API** (§4.2, §4.3, §4.5).

- contracts: the DTOs of the officer routes (`my-groups`, `my-days`, `decisions`) and the outcome
  schema, without `leave` until PR 4.
- api:
  - the officer permission, the page entry `hr.attendance-status-decisions` and the managed role
    (`status-officers/officer-role.ts`), the grant sync in `group.service.ts` and the reconcile in
    `hr.seed.ts`;
  - the officer permission's classification in `realtime-registry.ts`;
  - `status-officers/unsettled.ts` and the officer routes;
  - `decisionService.createRecorded`, the `present` time bound and the review-signal exclusion;
  - the unsettled and no-working-hours counts on `GET /groups`.
- web: the counts on the group card.

**PR 4 — the leave path** (§4.6).

- contracts: the outcome `leave`; the approval step `'officer'` (`hr-leave.ts`).
- api: `leaveRequestService.recordOnBehalf`; the route `my-days/:employeeId/leave-types`; the officer
  route accepting `leave`.
- web: the `'officer'` step label on the leave detail page.

**PR 5 — the officer's screen and the reminder** (§4.7, §4.9).

- web: `apps/web/src/modules/hr/attendance/pages/StatusDecisionsPage.tsx`,
  `apps/web/src/modules/hr/attendance/components/StatusDecisionDialog.tsx`, their queries and i18n.
- api: the sidebar row in `seed-navigation.ts` and `seed-application-sections.ts`; the reminder job in
  `hr.module.ts` `scheduledTasks`, with its logic in `status-officers/officer-reminder.ts`; the
  `hr.attendance.statusOfficerDaysWaiting` template in `hr.seed.ts`.

**E-1's deadline.** HR and managers can record a mission once PR 2 is merged, and officers through the
API once PR 3 is merged. E-1 must therefore be answered before the payroll month in which PR 2 merges
is frozen. Until it is answered the default stands. Changing it then means, for payroll, removing
`mission` from `ATTENDED_STATUSES` and its test; the daily sheet's counter and `attendanceBucket` group
`mission` with present and need the same decision.

## 11. Review

To be filled after the design review.

## 12. What the owner is told

After the review, in Arabic: what the review changed, and the defaults in §1.4 he may want to change.
E-1 comes first, because payroll cannot change it after a month with a mission is frozen.
