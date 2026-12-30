# Reporting lines — which job answers to which, set on the org chart (P-ORG-4)

**Status:** approved by the owner on 2026-12-23 in the Claude Code session of that day: the request (§1.1),
four decisions (§1.2, «موافق على التوصيات»), the defaults of §1.3 and a drawn sample of the five screens
(«ابدأ التنفيذ»). He took the recommendation on §1.4's three questions on 2026-12-24 («موافق على التوصيات»), and §1.5
lists what the author chose. On 2026-12-24 he asked for a job to answer to **several** others (D-RL-5, §1.2). The
decision this rests on is
[ADR-047](../03-decisions/ADR-047-reporting-lines-on-job-places.md). His words are quoted in «»; «» also marks
Arabic interface text.

**Amended 2026-12-29:** the chart has two structures, the head office's and the branches'
([org-chart design](org-chart-design.md) §12). A box belongs to one of them. An employee's own box is looked for in
the structure of the branch they work in (§4.2), a line may lead from one structure to the other, and an exception is
for a branch of the branches' structure, on a box of that structure (§4.1).

## 0. Terms

| Term | Meaning |
|---|---|
| **box** | One job in one place of the org chart: a live row of `job_title_places` ([ADR-038](../03-decisions/ADR-038-job-titles-placed-in-the-structure.md)). «أخصائي دعم فني» under two sections is two boxes. |
| **line** | A box's answer to «يتبع مين»: the boxes above it, one or more, with optional exceptions per branch. |
| **superior boxes** | The boxes a line names, for a given branch: that branch's exception, else the line's own boxes. |
| **own box** | The box an employee sits in, computed from their job, department and section (§4.2). |
| **working branch** | `operatingBranchId ?? branchId` of the employee ([operating-branch design](operating-branch-design.md), Q1): where they work, not where they are appointed. |
| **holder** | An employee in one of `EMPLOYED_STATUSES` whose own box is the box in question. |
| **able** | A holder who can act now: status `probation`, `active` or `onLeave`, and an active employee login linked to them. The status officers' rule ([status-officers design](attendance-status-officers-design.md) §0). |
| **direct managers** | Who stands above an employee: what «المدير المباشر» shows. |
| **deciders** | Who acts on that employee's requests today: the direct managers who are able, or the nearest level above that has one. |
| **personal line** | «تبعية خاصة»: one employee answers to one named employee, whatever the chart says. |
| **exception group** | A group on «مسؤولو المواقف والإجازات» («مسؤولو المواقف» before PR 5; `hr_attendance_status_officer_groups`). |

## 1. The request and the decisions

### 1.1 What the owner asked for

On 2026-12-23, with screenshots of the group editor and the IT department's chart:

- «هنا أنا حددت أشخاص بعينها ! لأ أنا عايز أحدد مسميات وظيفيه مش أشخاص»: name job titles, not people.
- «المسميات دي تبعيتها هتكون لمواقف الغياب وفى نفس الوقت للأجازات وطلباتها»: one line decides both who settles
  absences and who approves leave.
- «عايز نظبط دا من خلال شجرة الهيكل التنظيمي … وأحدد تبعيه كل مسمي لغيره من خلال زر فى نهاية مربع كل مسمي»: set
  from the org chart, by a button at the end of each job's box.
- «لو الشخص اللى بيحل مسمي وظيفي وله تبعيه .. تم تغيير مسماه أو نقله أو ترقيته أو حتى إخلاء طرفه يجب أن تظهر رساله
  أن هذا الشخص له تبعينه من الموظفين وسؤال ما إذا كان ستنتقل هذه التبعيه معه أم ستنتقل إلي أخر أم ستبقي للمسمي فارغاً
  أم ستبقي للمسمي ولكن لشخص أخر على نفس المسمي أو نقلها لأخر بمسمي أخر»: when a manager's title or place changes, or
  they leave, ask what happens to their reports, with those five answers.
- «التبعيه دي هي اللى تظهر فى بروفايل الموظفين (المدير المباشر—) .. لأنها فارغه للكل دلوقتي !»: the line fills the
  direct manager in the profile, which is empty for everyone.

### 1.2 The four decisions («موافق على التوصيات»)

| # | Decision |
|---|---|
| D-RL-1 | **One line per box, for the whole company, with exceptions per branch.** |
| D-RL-2 | **Leave goes to the manager, then to HR for the final approval**, as the system already does when a manager is known. A leave type whose own setting ends at the manager keeps it. |
| D-RL-3 | **«مسؤولو المواقف» stays for exceptions only**, such as top management, who have nobody above them. It covers leave too, and names job titles instead of people. |
| D-RL-4 | **«تنتقل معه» moves the people under them now**, not every job that answers to their old one: the same title has other holders in other branches. |

**D-RL-5, asked for on 2026-12-24:** «عايزك تسمح بإن المسمي الوظيفي يتبع أكثر من مسمي أخر». **A box may answer to
several boxes**, for the whole company or in one branch. The rest follows §1.3's rule for several holders of one job
(E-11).

### 1.3 Defaults he was told, and did not object to

- The line belongs to the **box**, not to the title's name.
- The manager is a superior box's holder **in the employee's own branch**; with none there, its holders elsewhere in
  the company. Several holders: **any one of them decides**.
- A vacant box, or one whose holder has no active account, passes the request **up a level**, and to HR at the end.
- Punch corrections and performance reviews already read the direct manager, so they follow the chart too.
- The question appears on promotion, transfer, title change and exit, and nothing is saved without an answer.
- Existing groups keep working, and an employee in a group follows the group, not the chart. Lines start empty; until
  they are set, everything goes as it does today.

### 1.4 Three questions the review raised

Put to him on 2026-12-23, each with a recommendation. **He took all three on 2026-12-24**: «موافق على التوصيات».

| # | Question | Decision |
|---|---|---|
| Q-RL-1 | A job that several branches have is vacant in one of them (Maadi's branch manager has left). By §1.3 every other branch manager would decide for Maadi's staff. | **A job held in more than one branch goes up a level.** A job held in one branch only, such as a section head at headquarters, serves every branch (§4.3). |
| Q-RL-2 | «إجازة» recorded from the absences page is final today, with no HR step. Every manager would get that. | **A manager's goes to HR for the final approval**, as D-RL-2. The officers of groups keep what they have (§4.6). |
| Q-RL-3 | A job is filled again after its people were given to somebody else. They would stay there, and the new holder would start with nobody. | **Ask when the job is filled:** «كان {n} موظفًا يتبعون هذه الوظيفة. هل يعودون إليها؟» (PR 6). |

### 1.5 Defaults chosen by the author

The first three were told to him with those questions («هعملها كده، إلا لو اعترضت»).

| # | Default | Why |
|---|---|---|
| E-1 | **A switch.** Lines route nothing until somebody turns them on, once the chart is filled in (§4.8). | Otherwise every line entered so far would start routing requests on the day a release lands. |
| E-2 | **Nobody makes themselves a manager.** A save after which the caller manages, or decides for, somebody they did not is refused; so is a personal line naming the caller. | The status officers' present rule (D-SO-6 and its §4.2): naming who settles attendance and settling it are kept apart. |
| E-3 | **Shared reports stay with the colleague.** The question on a manager's move counts and moves only the people who have no other direct manager. | One of two supervisors being promoted must not take the other's team. |
| E-4 | An existing group covers **absences only** until «تشمل طلبات الإجازة» is ticked on it. A new group starts ticked. | He was told that nothing changes until he changes it. |
| E-5 | A box can be marked **«أعلى الهيكل»**, and is then not counted as missing a line. | Otherwise the general manager's box is flagged for ever. |
| E-6 | An employee whose title is not in their place on the chart has **no line** (§4.2), and the profile says why. | Guessing a box would hand their requests, and other people's, to the wrong person. |
| E-7 | A box that others answer to **cannot be removed** until their lines change. Moving it inside its department keeps its lines. | Removing it would silently send its people's requests to HR. |
| E-8 | An employee's own personal line **ends when they themselves move** to another box or branch. | It was an answer about their old place. |
| E-9 | Editing lines is a **new permission**, `jobTitle.manageReporting`, handed at release to whoever holds `attendance.manageStatusOfficers`. | A line decides who approves other people's leave. `jobTitle.edit` was given to arrange a chart. |
| E-10 | The profile names the manager **whether or not they have an account**; if they cannot act, it also says who receives the requests. | He asked for the direct manager, not for the approver. |
| E-11 | With several superior boxes, **the holders of all of them are direct managers alike, and any one decides**. Their order means nothing. A request goes up only when nobody in any of them can act. A branch's exception **replaces** the line's boxes there. | It is §1.3's rule for two holders of one job. The other reading, that each must approve in turn, is a chain of approvals: «مسارات الموافقة» already does that for leave. |

### 1.6 Not in this phase

- A stand-in while a manager is on leave: an `onLeave` manager with an active login still decides, and HR can decide
  any waiting request, as today.
- Reporting lines on the printed chart; a chart drawn by lines rather than by department.
- Setting many boxes' lines at once (offered to him; he has not answered).
- Moving «مسارات الموافقة» (approval chains) onto the lines. A chain configured for leave still comes first
  ([leave design](leave-management-design.md) §16).
- Headcounts or seats on boxes (ADR-030, ADR-038).

## 2. What exists today

- **The chart** (`apps/api/src/platform/organization/org-chart`, `job-places`). Boxes are rows of
  `job_title_places` naming catalog entries. The job title's save writes them as a whole set (`planPlaces`): moving a
  job to another section soft-deletes one row and inserts another. `PUT /org-chart/order` writes only `position`, and
  the one-time fill inserts rows at boot. ADR-038: places describe; the only other reader is the job filters' option
  list.
- **The direct manager** is `employment.managerId`, a **login** id. «تغيير المدير», a transfer, direct registration,
  the job offer, a rehire and the reassignment of an exit write it. The owner reports it empty for everyone. Readers:

  | Reader | Uses it for |
  |---|---|
  | `leave-management/leave-requests/leave-request.service.ts` | the first step (`pendingManager`, else straight to HR); through `isSubjectManager`, who may decide, open, return early, cancel an approved leave or attach to a request; the inbox; the notices of a new request, a cancellation, a return due and a waiting approval |
  | `attendance/regularizations/regularization.service.ts` | the first step of a punch correction, the inbox, the notice |
  | `performance/cycles/cycle-materializer.ts` | the default evaluator, before the department's manager. The evaluator is compared as an **employee** id, and both sources are logins, so today's default can submit nothing. |
  | `notification-rules/rule-bridge.ts` | «and their manager». It looks the login id up as an **employee** id, so it finds nobody. |
  | `employees/employee.service.ts` | who is told about a hire and about a probation ending |
  | `employee-file/employee-file.service.ts` | who is told a file was opened |
  | `recruitment/hiring-documents/hiring-documents.service.ts` | copies it onto the set when it opens, and tells that login on completion |
  | `employees/employee.repository.ts` | `findDirectReports` (the `/subordinates` read, the exit question), the list filter |
  | `announcements/audience-criteria.ts`, `attendance/status-officers/members.ts` | «المدير المباشر» as a filter |

- **Exits** ask what happens to direct reports (`DirectReportsDecisionSchema`: reassign to one person, or none), and a
  probation failure is refused while there are any. Promotion and transfer ask nothing.
- **Who changes a person's place:** personnel actions (`employee-action.service.ts`), and the workforce roster import
  (`workforce-import/sync.ts`), which writes job, department, section, branch and exit straight to the record with no
  action and no action event.
- **Absences** are settled by the officers of a group (`attendance/status-officers`), who are named people. The module
  gives each officer's login a managed role that opens their page, and takes it back (`officer-role.ts`).

## 3. Shape of the solution

1. A box stores its line. The chart page shows it, and a button on the box edits it.
2. **One resolver** answers, for any employee, who their direct managers and their deciders are. It is computed when
   read and stored nowhere, like a group's membership.
3. The five-answer question on personnel actions, and the personal lines its answers write.
4. Every reader in §2 asks the resolver instead of the field.
5. Absences: deciders settle their people's days on the officer's page; exception groups come first.
6. **The chart step of the resolver is off until the switch is on** (E-1), so each part ships without routing anything.

### 3.1 Alternatives considered

| Choice | Alternative | Why not |
|---|---|---|
| Lines on the box row | A collection of lines keyed by box, in the HR module | A move or removal of a box must carry or guard its lines in the same transaction, and that write is the platform's. |
| Computed when read | Write each employee's manager on their file and refresh it | The answer changes with every hire, transfer, promotion, exit, account switch and chart edit, for people nobody touched. One missed refresh sends a request to somebody who no longer manages anyone. The company is under two thousand people: the whole answer is a few lean reads and one pass in memory. |
| A new personal-line field | Reuse `employment.managerId` | It is a login, so it cannot name a manager with no account, and job offers write it: a new hire's offer would shadow the chart. It becomes the last fallback (§4.3). |
| Exception groups win over the chart | The chart wins | He was told the group wins. It also keeps today's behaviour for every existing group. |
| One switch at the end | Ship the edit button last | He wants to fill about 150 jobs in; he can do it while the readers are being built, and see the managers appear on profiles. |

## 4. Design

### 4.1 The line on the box

`JobPlaceDoc` gains one field:

```ts
reporting?: {
  /** The first box this one answers to in every branch without an exception; null when only exceptions are set. */
  toPlaceId: ObjectId | null;
  /** The others beside it (D-RL-5); missing on a line saved before 2026-12-24. */
  alsoToPlaceIds?: ObjectId[];
  /** «أعلى الهيكل»: answers to nobody, on purpose (E-5). */
  isTop: boolean;
  exceptions: { branchId: ObjectId; toPlaceId: ObjectId; alsoToPlaceIds?: ObjectId[] }[];   // each branch once
  version: number;                                                                           // 1 on the first save
} | null
```

A missing field reads as null. The boxes of one choice count alike; they are stored apart only because a line held one
until D-RL-5, so older rows need no migration and a release rolled back to that day still reads the first. Everything
above the model reads and writes one list, `toPlaceIds` (`targetsStored`, `storedTargets`), of up to
`REPORTING_TARGETS_MAX` (10) boxes, each once. Four sparse indexes, `ix_reporting_to`, `ix_reporting_exception_to`,
`ix_reporting_also_to` and `ix_reporting_exception_also_to`, serve the removal guard; `migrateJobPlaceIndexes` builds
them at boot with the others.

**The write** is `orgChartReporting.set(placeId, input, by)` in `platform/organization/org-chart/org-chart.reporting.ts`,
in one transaction that loads the chart through its session, as every chart write does. In this order:

1. the box is live, and `input.basedOn` equals its `reporting.version` (0 when none), else `STALE_DOCUMENT`;
2. the shape: `isTop` with a target or an exception, a branch named twice, a branch that is not live or not one the
   box's structure takes exceptions for, or the box itself as a target is `REPORTING_TARGET_INVALID` (422);
3. each **new** target is a box the chart shows. A target already stored may stay even if its job was stopped or its
   section closed since, and so may an exception for a branch closed since: a form that was sent one keeps it by
   sending it back, as a stopped place does (`planPlaces`);
4. the lines stay free of loops **in every branch**: for the company-wide lines and for each branch any box has an
   exception for, walking up from the saved box, by any of the boxes named, never comes back to it (`REPORTING_LOOP`,
   422, whose details name the jobs on the shortest loop).

It audits the job title (`reportsTo`, old and new, a label for each box named), which is what tells open charts to refresh
(`platform.jobTitle` in the realtime registry), and emits `OrgUnitChanged` for the job. The entry also names which of the
job's boxes changed. Profiles and inboxes open at that moment show the change on their next read.

**One writer at a time.** A line, a move and a removal each change one row after judging the whole chart, so two in the same
instant would write different documents and both commit: a circle closed between two saves, or a line to a box just
removed. Each of these transactions also writes one shared document (`job-place-lock.ts`), so the second runs again on the
chart the first one left. The resolver still stops at a box it has already visited, whatever the data says.

**Moves and removals** (`planPlaces`, `job-title.service.ts`):

- in a department where a save removes **exactly one** of the job's places and adds **exactly one**, the row is updated
  in place: it keeps its id and its line, and its `position` goes back to null. Any other mix is removals and
  additions;
- a removed row that another job's line names is refused, by an edit or by deleting the job (`JOB_PLACE_HAS_REPORTS`,
  422, naming the jobs, the stopped ones marked: a stopped job is not on the chart, so nobody could otherwise tell whose
  line is in the way). Lines between two boxes removed in the same save do not count. A move onto a place the job
  already has is a removal, and is guarded as one;
- a stopped section or an inactive job hides its boxes and keeps their lines working: their holders are still employed
  there.

### 4.2 An employee's own box

`unitEntriesOf(index)`, extracted from `job-place-fill.ts`, maps a department row and a section row to their catalog
entries by the chart's own fold. A section row that is unlinked, or whose entry belongs to another department, counts
as directly under the department: the rule the one-time fill placed the boxes by. Then:

1. no department entry → no box (`notOnChart`);
2. the live boxes of their job title in that department, in the structure of their working branch; none →
   `notOnChart`;
3. the one whose section entry equals theirs → that box;
4. an employee **with no section**, and exactly one box in the department → that box;
5. else `notOnChart` when their section has none, `ambiguous` when they have no section and the title has several.

### 4.3 The resolver

`apps/api/src/modules/hr/reporting-lines/reporting-tree.ts` is pure: `resolveReporting(snapshot)` answers
`answerFor(employeeId)`, `directReportsOf(employeeId)` and `decidedBy(employeeId)`. `reporting-snapshot.ts` loads the
snapshot: the chart (`loadOrgChart`), the employed people as a lean projection, and the active employee logins in one
lean read (`userService.activeEmployeeLogins`, new). "Serving" is the status officers' own list of statuses, moved to
`modules/hr/shared/serving.ts` and imported by both. No caller scope: a line is the company's rule, not the reader's
grant.

`answerFor(E)`, with `b` = E's working branch (`currentOperatingBranch`):

1. **Personal line** to P, when P is still employed: direct = [P]. Deciders = [P] if able, else P's own deciders.
2. **Chart** (skipped while the switch is off): S = the superior boxes of E's own box for `b`. The people of each for `b`
   are its holders working in `b`; with none there, all its holders **if they work in one branch**, else nobody
   (Q-RL-1). A job the head office has too, in the same place of its own structure, counts as held in several branches
   though its box there is another one: a head in Tanta is not Alexandria's while the head office has one as well, as
   before the chart was divided. The head office's own box is one branch's, and serves whoever answers to it.
   Each box is asked this by itself. Direct = the people of all of them. Deciders: at each level, the able
   ones among them; none in any box of the level → the superior boxes of all of S for the same `b`, less those already
   visited; stop when there are none.
3. **File**: `employment.managerId`, only when E has no superior box: the employee that login belongs to. A line that
   leads only to vacant jobs does not fall back to it.
4. Otherwise nobody: HR, as today.

E is never their own manager or decider at any level, and an employee whose answer is already being worked out ends a
chain of personal lines instead of repeating it.

| E's own box | `source` | `gap` | direct | deciders |
|---|---|---|---|---|
| any, with a personal line | `personal` | null | P | P, or P's deciders |
| has superior boxes, one of them held for `b` | `chart` | null | the people of all of them | the nearest able level |
| has superior boxes, none held for `b` | `chart` | `vacant` | none | the nearest able level |
| no line; or only exceptions, none for `b` | `file` or `none` | `noLine` | the file's manager | theirs |
| `notOnChart` or `ambiguous` | `file` or `none` | that reason | the file's manager | theirs |
| «أعلى الهيكل» | `none` | `top` | none | none |

A request loads the snapshot once and asks it as often as it needs; the nightly and boot jobs do the same.

### 4.4 Endpoints

Under `/hr/reporting-lines`. The first four need `jobTitle.manageReporting` at organization scope.

| Method and path | Does |
|---|---|
| `PUT /:placeId` | Sets a box's line: `{ toPlaceIds, isTop, exceptions: { branchId, toPlaceIds }[], basedOn }`. Refuses a save that puts somebody new under the caller, as their direct manager or as the one who receives their requests over a vacant job (`REPORTING_SELF_APPOINTMENT`, 403). Answers the fresh `OrgChartDto`, as the chart's other writes do. |
| `POST /preview` | The same body with `placeId`, unsaved. Answers `{ employeeCount, personalCount, groups }`: the box's employees by working branch and direct managers, each group with its count, up to five managers named (and how many more), which of the jobs above are vacant there (`vacantJobs`), and who receives the requests when that differs. Refusals are the save's, `basedOn` and the caller's own appointment included. |
| `GET /state`, `PUT /state` | `{ active, boxesWithoutLine, employeesWithoutManager, employeesToHr }`: whether the switch (§4.8) is on, how far the chart is from complete, and how many people have nobody above who can act, so that HR decides their requests (the top aside in both counts of people). `PUT { active }` turns it and answers the same (PR 5); it writes the setting under this key alone, without `setting.edit`. |
| `POST /:placeId/clear-personal` | Ends the personal lines of the employees in that box (PR 3). |
| `GET /employees/:id/returning`, `POST { back }` | The people a job left behind who may come back to its holder now, and whom they answer to meanwhile; and the answer. Behind `employee.manageActions`, within the caller's scope over the employee (PR 6). |
| `GET /employees/:id/reports?type=…` | Whom a move concerns. The query names it as the action would (`type`, `jobTitleId`, `branchId`, `departmentId`, `sectionId`, `operatingBranchId`); without a `type` the employee leaves. Answers `{ asked, keptCount, sharedCount, otherHolders, ifVacant, elsewhereCount, isInUse }`: the people the move would leave without a manager (§4.5), how many stay with the employee in the new place, how many a colleague shares and keeps, who else holds the job (only when somebody is asked about), who would answer for them were the job left vacant, and how many people under **other** managers would lose theirs because the job comes to a second branch. `isInUse` is the switch: while it is off the dialog names no receiver of requests, as the profile does. Behind `employee.manageActions` or `employee.exit`, within the caller's scope over the employee (PR 3). |

`GET /platform/org-chart` gains, on each of a job's places, `id` and `reporting`:
`{ isTop, targets, exceptions: { branchId, branch, targets }[], version }`, each target with its job, department and
section names, so a line to a stopped job can still be named. The read, the page's route and its sidebar row accept `jobTitle.manageReporting` beside
`department.view`: whoever is given the key can open the page.

The employee detail reads (`GET /hr/employees/:id`, the self-service profile) gain
`reporting: { source, gap, superiorJobs, managers } | null`: `managers` is how many there are and the first five, each as
id, code, name, job title and branch. They read the chart whether or not the switch is on, so he sees managers appear as
he fills it in. From PR 4 on they also carry `handledBy`, set only when the switch is on and the deciders differ from the
direct managers. List reads answer null and pay nothing.

### 4.5 Personnel actions and personal lines (PR 3)

`employment.personalManagerId: ObjectId | null` (an **employee**), with a partial index over the few who have one.

**The question.** A promotion, a transfer, a change of operating branch, a failed probation and every exit carry an
optional `reports` decision:

```ts
{ follow: true }                  // «تنتقل معه» — not on an exit or a failed probation
{ toEmployeeId: string }          // «تبقى للمسمى، لشاغل آخر له» or «تنتقل إلى موظف بمسمى آخر»
{ leaveVacant: true }             // «تبقى للمسمى شاغرًا»
```

- **It is about the people the action would leave without a manager** (`movedAway`), read whether or not the switch is on:
  these are the managers the profiles show. They are:
  - the employee's **sole** reports (E-3), less those the chart gives the employee alone again in the new place: a new box
    above theirs, or the same job in the branch they work in. The head office's box and the branches' box of one job are
    the same job. A line naming the employee ends for these, and the chart answers.
    So a deputy given a team by name and then promoted into its head's job keeps it, whatever is answered about the
    deputy's own people;
  - the shared reports the move leaves with nobody: a colleague answers for another branch only while one branch holds the
    job (§4.3 step 2), and the move may end that.
- The server requires it (`REPORTS_DECISION_REQUIRED`, 422, with the count) when there is anybody to ask about, that is,
  only when the action changes the employee's box or working branch, or ends their service. Somebody with no box stands
  where their job, department and section say, so a change of title off the chart is asked about too. An answer nobody
  needed is ignored.
- The dialog reads the same, for the place chosen so far. Under «تبقى للمسمى شاغرًا» it **names who would answer for them**,
  since that is not always the job above: the job's last other holder, in another branch, may. It also says how many
  people under other managers lose theirs, which stops nothing.
- `toEmployeeId` must be a serving employee (`REPORTING_MANAGER_NOT_SERVING`), not the employee, not the caller (E-2), and
  must not answer, at any level, to one of those who would answer to them (`REPORTING_LOOP`). It may be one of the
  reports: the senior who takes over; the others answer to them, and they go back to the chart.
- Nor may an answer bring them to the caller: **through** the one it names, who may have no account, or by ending the line
  of somebody the employee could go on managing (E-2). It is compared with the company once the employee has moved and
  nothing has been said of their people: what the move itself brings the caller, no answer gave them.
- All of it is judged on the company as the action will leave it, without the employee's own personal line, which the
  action ends (E-8, below).
- It is applied with the action, on its effective date, to the people of that day: who answered to the employee is read
  before the change, and the lines worked out and written **after** the employee is saved (`reports-decision.ts`, pure).
  - `follow` stands while the employee is suspended: they stay the direct manager and the requests go up meanwhile.
  - `follow` and `toEmployeeId` write `personalManagerId` on each report, except where the chart alone already gives exactly
    that person.
  - `leaveVacant` clears the personal lines, and the managers on file, that named the employee.
  - An answer that no longer stands (the named person has left, or would close a circle), or none where none was needed on
    the day it was recorded, is applied as `leaveVacant`: the chart answers and the action goes through. The action's change
    list says what was done, the employee's history shows it, and each report's own audit says whom they were given to.
  - After an exit, an employee whose file still names the leaver, while the chart gives them to somebody else, was not
    asked about: the file is cleared, since that login is closed and requests are still sent by it.
  - Every line written raises the employee's version, so a form opened before a hand-over is refused as stale.
- The exit's older `directReports` shape stays accepted, so scheduled exits still apply: `reassignToEmployeeId` reads as
  `toEmployeeId`, `leaveUnassigned` as `leaveVacant`. Both shapes together are refused.

**A report's own move** (E-8): an action that changes an employee's job, department, section or working branch clears their
own `personalManagerId` and records it, unless the transfer names a manager. A file naming somebody else keeps them.

**Nobody makes themselves a manager here either** (E-2). Naming the caller is refused in `toEmployeeId`, «تغيير المدير» and
a transfer's manager. So is ending a personal line, one employee's or a whole box's, when the chart would then give them
to the caller.

**«تغيير المدير»** sets the personal line: `managerEmployeeId`, any serving employee but the caller, or null for «الرجوع إلى
تبعية الشجرة». The older `managerId` (a login) stays accepted and is mapped the same way.

**The manager on file moves with the line.** Until PR 4 the requests are sent by `employment.managerId`. «تغيير المدير» sets
both; the question moves it for the reports whose file names the employee who moves or leaves; ending a personal line
clears it where it names the same person. After PR 4 nothing reads it but §4.3 step 3.

**When a job is filled again** (Q-RL-3, PR 6). A line written by `toEmployeeId` for somebody the **job** gave their manager
also stores the box, the branch its holder worked in and when (`employment.personalManagerFrom`). It ends with the line: a
manager named for any other reason clears it. Handed on again, by whoever they were given to, it stays. `follow` stores
nothing: the people went with their manager, and that was the answer.

- **Whoever holds that box in that branch is asked about**, on their profile: «كان {n} موظفًا يتبعون هذه الوظيفة. هل يعودون
  إليها؟», with whom they answer to now. It is read from the state (`returning.ts`, pure), not raised by the action, so a
  hire, a promotion, a rehire, a roster and an action dated ahead all ask it, and it stands until it is answered.
- Only the people the chart would give to that holder are counted, since the lines may have changed meanwhile.
- **«نعم»** ends their lines and the chart answers. **«لا»** forgets the job they came from: nobody is asked again. Each of
  them has either in their own audit. Nobody answers «نعم» for themselves (E-2).
- HR (`employee.manageActions` at organization scope) is told once for each hand-over, in the app, after an applied action, a
  hire or a roster; the notice opens the profile.
- A new holder who works in another branch is not asked. The line dialog still shows how many of a box's people have a
  personal line, with «إعادتهم إلى الشجرة» (`POST /:placeId/clear-personal`), which covers that case and every other.

**The roster import** asks nobody. It clears the personal line of somebody it moves, and, for somebody it marks as having
left, the personal lines and the managers on file that named them; the chart answers for all of them, and each has it in
their own audit. **«مسح نهائي»** does the same for the person it erases (`manager-gone.ts`).

**Outside people** («موظفون خارجيون», `origin: 'external'`) are on the list for custody only. They hold no box, manage nobody,
answer to nobody and are in no group, whatever title they were registered under.

**An action for today** is applied by the request that records it. The ten-minute scheduler leaves alone what was recorded
in the last five minutes, so the two never apply one action twice.

### 4.6 What each reader does with it (PR 4)

`loadReportingRoutes()` (`request-routes.ts`) is what every reader asks, once per request or job: `deciders(employee)`
and `managers(employee)` give logins; `decidedBy`, `managedBy` and `reportsOf` give a query clause over employees.
`loadManagerFinder()` answers with an employee id, for a review. A notice about something already done never fails it:
when the managers cannot be read, it goes to HR or to whoever else it names.

**While the switch is off the answer is the file's login, exactly as before the lines** — not the resolver without its
chart step. A suspended manager still receives, nobody is climbed to, and no snapshot is read. The one change is the
review's default evaluator, which was a login where an employee belongs, and is now that login's employee.

| Reader | Now |
|---|---|
| Leave: first step | `pendingManager` when there is a decider, else `pendingHr`. A configured and staffed approval chain still comes first. |
| Leave: `isSubjectManager` (decide, open, return early, cancel, attach) and the inbox | any decider **now**, as the current manager is asked now; plus HR as today |
| Leave: every notice that goes to the manager | every decider |
| Punch corrections | the same: first step, inbox, notice. The inbox is `/attendance/regularizations`, whose first tab is open to any login as `/leave/approvals` is; «تحديد موقف الموظفين» and «حضوري» lead a manager to it. Once the manager approves, HR is told, as for a leave. HR's own direct correction tells no manager. |
| Performance: default evaluator | an **employee** id: the first direct manager who can act, else the department manager's own employee record, else none; never the employee themselves. Whoever is named lists and submits the review by that alone, with no key (`performance-module-design.md` §4.1). |
| «and their manager» in notification rules | the direct managers' logins |
| A hire, a probation ending, a file opened, hiring documents complete | the direct managers' logins, read when the notice is sent; the hiring-documents row stops copying the field. The first two tell the manager as news, opened in the inbox, since the employee's page asks for `employee.view`; the probation's decision is asked of HR (`employee.manageActions`), always. Each is told once for a deadline and once more the day before it. |
| `/subordinates` | `directReportsOf` |
| «المدير المباشر» as a filter (announcements, groups, the employees list) | the callers resolve the chosen managers to employee ids first and pass `managedEmployeeIds` to the query builders, which stay synchronous; one snapshot serves every group of a request |

A pending request whose last decider disappears stays `pendingManager`; HR decides it, as it can today.

### 4.7 Absences (PR 5)

**Who settles an employee's days:** if an active group covers them and has an able officer **other than themselves**,
its officers. Otherwise their deciders. The officer reads and writes (`officer.service.ts`) take «my people» = the
members I am an officer for + the employees I decide for whom no such group covers. The page's group filter lists my
groups as today; without it the page lists everybody. The listing range, the direct window and "nobody settles their
own day" are unchanged.

Lines are read as they are **today**, for past days too: that is how groups work now, and the operating-branch design's
PR 2 is what makes coverage per day (`coversDay`). Whichever lands second applies that rule to both.

**«إجازة» by a decider** (Q-RL-2) is filed as the officer's is, but stops at HR's step (`pendingHr`) with the manager's own
step written (`recordedBy: 'manager'`), instead of being approved in the same call. The dialog says so before it is sent.
The day leaves the page while the leave waits, as a day with any pending leave does, and comes back if HR refuses it.

**The page's key.** `officer-role.ts` gives the managed role to every login that may settle somebody's days, whether
through a group or a line. One chart edit or transfer can change this for people it does not name, so the sync stops
working person by person: `syncOfficerGrants()` computes the whole set from one snapshot, compares it with who
holds the grant and writes the difference; a removal is checked again against a fresh snapshot. It runs at
boot, and after a group write, any `OrgUnitChanged` (a line, a job moved, a unit linked to the company list), the switch,
every applied personnel action, a hire, an uploaded roster (`hr.employee.rosterApplied`, once for the file: the import
cannot call it, attendance reads employees and employees may not read attendance), people given back to the chart
(`hr.employee.managerLinesChanged`: «نعم» of §4.5, a whole box's «إعادتهم إلى الشجرة», a person erased), and the login events.
Runs are coalesced: one at a time, and at most one waiting.

**The morning reminder** counts the days each decider has waiting, as it does for officers.

**Exception groups:**

- `officerJobTitleIds: ObjectId[]` joins `officerEmployeeIds`. A title's holders are the employed people with that job
  title, on the chart or not. For a given member they are taken as in §4.3 step 2: those working in the member's
  working branch, else all of them if they work in one branch. A title officer's members are the ones they are taken
  for, and `memberCount` on their page counts those.
- **New names are titles.** A save may keep or remove people already named and may not add one (a field problem,
  `STATUS_OFFICER_PERSON_NOT_ALLOWED`). A group needs at least one title or one remaining person.
- A caller may not add a title they hold (`STATUS_OFFICER_SELF_APPOINTMENT`, today's rule), nor tick `coversLeave` on a
  group whose officer they already are.
- The page's group filter counts the members the reader is taken for, never the reader.
- `coversLeave: boolean`. Missing reads as false (E-4), and an edit that does not send it keeps it. When true, the group's able officers other than the employee
  stand **instead of** the deciders of §4.6 for leave, in every place that asks `isSubjectManager`. The lookup is
  registered by the attendance module on a seam the leave module declares, because attendance already imports leave.
- Punch corrections always follow §4.6: a group never covered them.
- The page becomes «مسؤولو المواقف والإجازات». The editor picks titles, each with its current holders and whether they
  have an active account; people named earlier are shown as today with only ✕.

### 4.8 Screens

As the approved sample. Strings are formal Arabic and in `i18n.ts` with English.

- **Chart** (`ChartBoard.tsx`): under each job, «يتبع: {job}», or «يتبع: {job}، {job}» for several, or «أعلى الهيكل», and
  how many branches differ. For holders
  of `jobTitle.manageReporting` at organization scope also «بدون تبعية» in amber (to anybody else a missing line is not a
  thing to do), the button at the end of the box, in and out of edit mode, and the card header's count of boxes without a
  line. On a phone the same rows, in the indented tree.
- **The switch**: for those holders, a notice above the chart: «التبعية التي تُحدَّد هنا تظهر في ملفات الموظفين، ولا تؤثر في أي
  طلب بعد», with how many jobs and employees are left company-wide, and in PR 5 «بدء العمل بالتبعية». It asks first, saying how many jobs have no line, how many employees no manager, that a vacant job passes requests up, and how many employees' requests would reach HR because nobody above can act. It says that requests already with HR stay with HR, and stopping says the same of those whose file names nobody. Once on, «إيقاف العمل
  بالتبعية» stands in the same place. It is the setting `hr.reporting.linesActive`, false by default; the general settings
  screen sends its reader here instead of showing a tick, since only the chart can say what is still missing. The notice
  ships in PR 2; the button in PR 5, when everything reads the lines.
- **Line dialog**: «يتبع المسمى» (a searchable list of every shown box, each with its department and section, less the
  box itself; a stored target that is no longer shown is added, marked «موقوفة»; plus «أعلى الهيكل: لا يتبع أحدًا»),
  «استثناءات الفروع», and the preview, refreshed as the draft changes. Under the list, and under each exception's,
  «+ إضافة مسمى آخر» adds one more list for one more job (`JobsAbove.tsx`): what one list has chosen the others do not
  offer, clearing one takes its row away, and a row left blank is not saved. «أعلى الهيكل» is offered in the first list
  only, and stands alone. With two jobs or more the hint says that any one decides and when requests go up. The preview
  names the jobs that are vacant, with their places, beside the managers of the others.
- **Profile** (`EmploymentView.tsx`): the managers with their job and branch; «شاغر» with the superior jobs and, once the
  switch is on, who receives the requests; the badge «تبعية خاصة»; or the reason there is none.
- **Personnel action dialogs**: the amber question panel, shared by all four, and the "take back" question.
- **Groups page**: §4.7.

## 5. Edge cases

| Case | What happens |
|---|---|
| The superior box has holders in three other branches and none here | It is vacant here; the request goes up (Q-RL-1). |
| Its two holders both work at headquarters | Both are direct managers of every branch without its own, and either decides. |
| A box answers to two others, and one of them is vacant here | The holder of the other is the direct manager and decides. Nothing goes up. |
| A box answers to two others, held here by two people, and one of them leaves | Their reports are shared (E-3): no question, and the holder of the other job has them. |
| A box answers to a head and to that head's own manager | Both are direct managers. When neither can act, the request goes to whoever stands above that manager. |
| The branch's only holder is suspended | They are still the direct manager on the profile; requests go up a level. |
| A manager's box answers, by exception, to one of their own reports' boxes in one branch | Refused as a loop in that branch. |
| Two people hold the superior box in the branch and one leaves | Their reports are shared: no question, and the colleague has them. |
| Two people hold it at headquarters for every branch, and one moves to a second branch | The branches with no holder of their own have nobody now: their people are asked about. |
| Somebody in a second branch is promoted, or hired, into a job one branch held for everybody | The other branches' people go up a level (Q-RL-1). The promotion's dialog says how many; a hire says nothing, and the chart's notice counts them. |
| The job is left vacant and one other branch still holds it | The holder there is their direct manager (§4.3 step 2), and the dialog says so by name. |
| The employee is in two groups | Any able officer of either but themselves, as today. |
| A group whose titles are all vacant, or whose only officer is the employee | The chart answers for them, then HR. |
| A department not linked to the company list | Its people have no box; `gap: 'notOnChart'`. |
| A seconded employee | Their manager is the one of the branch they work in. A group still selects them by their appointment branch until the operating-branch design's PR 2. |

## 6. Security

- `jobTitle.manageReporting` is asked at organization scope on every route: a line reaches every branch.
- Nobody gives themselves reports (E-2). HR's check (`self-appointment.ts`) compares the people the author manages or
  decides for before and after, inside the transaction of every write that sets a line **or moves a job's box**: with
  `jobTitle.edit` alone, dragging a job into the section where one holds it would otherwise do the same. A personal line may
  not name the caller. A login that is nobody's employee, such as a system account, has no box and
  is never refused. Two holders can still name each other; the audit says who saved every line.
- **Two ways round it are accepted**, both from a wide key and both on record. Renaming a department or section row that
  was never linked to the company list folds it into the entry of that name (`section.edit`, `department.edit`), and can
  put its people in a box. Deleting or narrowing an exceptions group (`attendance.manageStatusOfficers`) gives its members
  back to whoever manages them on the chart, which may be whoever does it; somebody else set that line.
- Nobody decides their own leave, punch correction or day: the subject checks of each module are unchanged and run after
  the resolver.
- The preview and the reports list show names, codes, jobs and branches, nothing else from the file.

## 7. Release

- No migration. The switch is off, boxes have no line, no employee has a personal line and every group has
  `coversLeave` missing. **No release changes who receives a request**; turning the switch on does.
- `reporting-line-grants.ts` hands `jobTitle.manageReporting` once to every role holding
  `attendance.manageStatusOfficers` (no delegated grant, which is a branch's while the key works at organization scope;
  and no «الموارد البشرية فقط» role, whose accounts hold HR's own keys only and cannot open the chart), under a versioned run key (`go-live:hr-reporting-line-grants:v1`), started from
  `server.ts` as `status-officer-grants.ts` is, never from the worker.
- D-RL-5 needs no migration either: a line saved before it names one box, as it did. Rolled back, a line of several is
  read as its first box, and saving it there keeps only what that form shows.
- D-RL-5 renames fields that the pages read, so **a tab left open across that release has to be reloaded**. Until then its
  chart shows every line as «بدون تبعية», and two things end in the error page, which offers the reload: the profile of
  an employee whose jobs above are all vacant, and the window of a line with a branch exception. It cannot change a line:
  its save is refused (400).
- Rolling back a release leaves fields that nothing reads. Turning the switch off routes requests as before it.

## 8. Testing

- **Unit** (`reporting-tree.spec.ts`): §4.2's steps; every row of §4.3's table; branch-first, one branch against
  several, several holders, several superior boxes, vacant and unable levels, exceptions at an upper level, loops of
  boxes and of personal lines, self; `directReportsOf` and `decidedBy` agree with `answerFor` over a generated company.
  (`job-place-plan.spec.ts`, new) the in-place move, each mix that is not one, the guard. (`org-chart.reporting.spec.ts`)
  the loop check per branch, targets no longer shown.
- **Integration**, one spec per PR: the line write (stale, loop, self, removed target, audit), preview, profile, grants
  (1); each answer to the question on each action, immediate, scheduled and no longer applicable, shared reports, the
  import (3); leave through a chart manager to HR, return and cancel, two holders, a vacant box, a punch correction, a
  review that its evaluator can submit, **nothing routed while the switch is off** (4); the officer's page through the
  chart, a group taking precedence, «إجازة» waiting for HR, the key given and taken after a line edit and a transfer,
  title officers, `coversLeave` (5). For D-RL-5: a line of several, a row of the older shape, the removal guard on the
  second box, the jobs a preview calls vacant, and a leave that either of two jobs decides.
- **Web**: the rows, the dialog and its preview, the switch, the profile's states, the question panel, the group editor.

## 9. Delivery plan

One pull request each, merged when CI is green. `main` deploys itself, so the switch stays off until PR 5 adds its
button. The setting itself arrives with PR 4, the first thing that reads it: before that it would promise a routing that
does not exist.

| PR | Holds |
|---|---|
| 1 (built) | §4.1 to §4.4 without the two PR 3 endpoints: storage, the write, moves and removals, the resolver, preview, the state read, profile DTO, the permission and its one-time grant. ADR-047. API and contracts only. |
| 2 (built) | §4.8's chart, line dialog, notice and profile. From here the owner can fill the chart in and see managers appear. |
| 3 (built) | §4.5: personal lines, the question, «تغيير المدير», the import. |
| 4 (built) | §4.6: every reader, behind the switch's setting; «يستقبل طلباته» on the profile. |
| 5 (built) | §4.7: absences, the groups page, and the switch's button. Nothing is routed until the owner presses it. |
| 6 (built) | Q-RL-3, §4.5: the question when a job is filled again. |
| 7 (built) | D-RL-5: a job answers to several (§4.1, §4.3, §4.4, §4.8). |

**PR 1's files.** Contracts: `platform/org-chart.ts` (the line's schemas and DTO), `modules/hr-reporting-lines.ts` (new:
preview, state, profile), `modules/hr-employee.ts` (`reporting`), `permissions/platform.ts`
(`jobTitle.manageReporting` on `platform.job-titles`), `errors/index.ts` (`REPORTING_TARGET_INVALID`, `REPORTING_LOOP`,
`REPORTING_SELF_APPOINTMENT`, `JOB_PLACE_HAS_REPORTS`, worded in `apps/web/src/shared/lib/errors.ts`). Platform:
`job-places/job-place.model.ts`, `job-place.repository.ts`, `job-place-indexes.ts` and its spec, `job-place-fill.ts`
(gives up `unitEntriesOf`), `org-chart/org-chart.reporting.ts` (new) and its spec, `job-place-plan.ts` and its spec
(new), `org-chart.load.ts`, `org-chart.groups.ts`, `org-chart.routes.ts`, `job-titles/job-title.service.ts`,
`users/user.repository.ts` and service (`activeEmployeeLogins`). HR: `reporting-lines/` (tree, snapshot, service,
controller, routes), `shared/serving.ts`, `employees/employee.controller.ts` and mapper, `go-live/reporting-line-grants.ts`
and its spec, `hr.module.ts`, `server.ts`, `seed-navigation.ts`. Pinned counts and generated files:
`page-registry.spec.ts`, the permission matrix (`npm run gen:permission-matrix`).

Each later PR lists its files the same way in its description. Documents updated with the PR that changes them:
`leave-management-design.md` (routing), the status-officers design (officers by title, `coversLeave`, the chart),
`org-chart-design.md` (§1.4's "describe only"), `CHANGELOG.md`.

## 10. Review

**2026-12-23, three fresh-context reviewers in parallel** (`egm-design`, `egm-implementation-readiness`,
`egm-codebase-details`) on the first draft and its ADR. Not run: `egm-zoom-out`, `egm-comprehension`,
`egm-structural`, `egm-style`, and the re-run after fixes. They made 42 findings, about 28 after merging.

**What changed the design:**

- **The order and the switch.** All three found that moving the exit question to the chart before the write behind its
  answer would record reassignments that never happened. The question now comes before the readers, and nothing routes
  until a switch is turned on (E-1).
- **Nobody appoints themselves** (E-2), **shared reports** (E-3), and a group whose only officer is the employee.
- **No guessed boxes** (§4.2 step 4): the first draft put a title's only box on everybody with that title in the
  department, which also made them other people's managers.
- **Loops of personal lines**, the answer table of §4.3, the move's pairing rule, targets no longer shown, how answers
  that expired are applied.
- **Readers and writers the first draft missed:** four more leave acts, hiring documents, the review evaluator's id
  (wrong today), the roster import.
- **Access:** the key belongs to the platform, whose page it opens, and opens the chart by itself.
- **The ADR's number:** 046 was reserved by the operating-branch design.

**Escalated to the owner** (§1.4): Q-RL-1 to Q-RL-3. **Contested:** none. **Declined:** none. **Open:** the answers.

**2026-12-26, four fresh-context reviewers in parallel** on what parts 3 to 6 merged, before the switch is turned: who
decides each request, the page's key and self-appointment, the personnel actions, and the screens. They reported 32
findings, 26 after merging, most of them reproduced over HTTP. Each was checked against the code before it was fixed.

- **Would have stopped punch corrections:** managers were sent them and had no page to decide them on, and HR was not told
  after a manager approved (§4.6).
- **Who is asked about** (§4.5): people a colleague could no longer answer for were not, people the new place gives back
  were, and an answer could bring people to its author through somebody with no account.
- **The page's key** did not follow people given back to the chart (§4.7), and outside people counted as staff.
- **What the switch's question said** was untrue in both directions (§4.8), and so was «تبقى للمسمى شاغرًا».
- **Evaluators** the chart names could not open or submit their reviews.
- **Accepted and stated**, not fixed: the two ways round self-appointment in §6.
- **The fixes were reviewed in their turn** by three more, who found eleven faults in them, all fixed: among them an answer
  judged with a line the action ends, a receiver named while the lines are off, and a probation notice sent daily to all HR.
- **Not checked:** production data, and load with the whole company signed in.
