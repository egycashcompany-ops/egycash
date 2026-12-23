# Reporting lines — which job answers to which, set on the org chart (P-ORG-4)

**Status:** approved by the owner on 2026-12-23 in the Claude Code session of that day: the request (§1.1),
four decisions (§1.2, «موافق على التوصيات»), the defaults of §1.3 and a drawn sample of the five screens
(«ابدأ التنفيذ»). §1.4 lists what the author chose that he has not been asked. The decision this rests on is
[ADR-046](../03-decisions/ADR-046-reporting-lines-on-job-places.md). His words are quoted in «»; «» also marks
Arabic interface text.

## 0. Terms

| Term | Meaning |
|---|---|
| **box** | One job in one place of the org chart: a live row of `job_title_places` ([ADR-038](../03-decisions/ADR-038-job-titles-placed-in-the-structure.md)). «أخصائي دعم فني» under two sections is two boxes. |
| **line** | A box's answer to «يتبع مين»: the box above it, with optional exceptions per branch. |
| **superior box** | The box a line names, for a given branch: that branch's exception, else the line's own box. |
| **own box** | The box an employee sits in, computed from their job, department and section (§4.2). |
| **working branch** | `operatingBranchId ?? branchId` of the employee ([operating-branch design](operating-branch-design.md), Q1): where they work, not where they are appointed. |
| **holder** | An employee in one of `EMPLOYED_STATUSES` whose own box is the box in question. |
| **able** | A holder who can act now: status `probation`, `active` or `onLeave`, and an active employee login linked to them. The status officers' rule ([status-officers design](attendance-status-officers-design.md) §0), read by the same function. |
| **direct managers** | Who stands above an employee: what «المدير المباشر» shows. |
| **deciders** | Who acts on that employee's requests today: the direct managers who are able, or the nearest level above that has one. |
| **personal line** | «تبعية خاصة»: one employee answers to one named employee, whatever the chart says. |
| **exception group** | A group on «مسؤولو المواقف» (`hr_attendance_status_officer_groups`). |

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

### 1.3 Defaults he was told, and did not object to

- The line belongs to the **box**, not to the title's name.
- The manager is the superior box's holder **in the employee's own branch**; with none there, its holders elsewhere in
  the company. Several holders: **any one of them decides**.
- A vacant box, or one whose holder has no active account, passes the request **up a level**, and to HR at the end.
- Punch corrections and performance reviews already read the direct manager, so they follow the chart too.
- The question appears on promotion, transfer, title change and exit, and nothing is saved without an answer.
- Existing groups keep working, and an employee in a group follows the group, not the chart. Lines start empty; until
  they are set, everything goes as it does today.

### 1.4 Defaults he has not been asked

| # | Default | Why |
|---|---|---|
| E-1 | **An existing group covers absences only** until somebody ticks «تشمل طلبات الإجازة» on it. A new group starts ticked. | He was told that nothing changes until he changes it. Switching leave on for groups written for absences would reroute leave on the day of the release. |
| E-2 | **A box can be marked «أعلى الهيكل»** (answers to nobody). It is then not counted among the boxes without a line. | Otherwise the general manager's box is flagged for ever. |
| E-3 | **An employee whose title is not in their department on the chart has no line** (§4.2), and the profile says why. | Guessing a box would hand their requests to the wrong person. |
| E-4 | **A box that others answer to cannot be removed from the chart** until their lines are changed. Moving it to another section of the same department keeps its lines. | Removing it would silently send its people's requests to HR. |
| E-5 | **An employee's own personal line ends when they themselves move** to another box or branch. | It was an answer about their old place. |
| E-6 | **Editing lines is a new permission**, `reportingLine.manage`, handed at release to whoever holds `attendance.manageStatusOfficers` (the people who name who settles absences today). | A line decides who approves other people's leave. `jobTitle.edit` was given to arrange a chart. |
| E-7 | **A manager's name on the profile shows whether or not they have an account;** if they cannot act, the profile also says who receives the requests. | He asked for the direct manager, not for the approver. |

### 1.5 Not in this phase

- A stand-in while a manager is on leave: an `onLeave` manager with an active login still decides, and HR can decide
  any waiting request, as today.
- Reporting lines on the printed chart; a chart drawn by lines rather than by department.
- Setting many boxes' lines at once (offered to him; he has not answered).
- Moving «مسارات الموافقة» (approval chains) onto the lines. A chain configured for leave still comes first
  ([leave design](leave-management-design.md) §16).
- Headcounts or seats on boxes (ADR-030, ADR-038).

## 2. What exists today

- **The chart** (`apps/api/src/platform/organization/org-chart`, `job-places`). Boxes are rows of
  `job_title_places` naming catalog entries. They are written only by the job title's own save, as a whole set
  (`planPlaces`): moving a job to another section soft-deletes one row and inserts another. ADR-038: places describe,
  and no other flow reads them.
- **The direct manager** is `employment.managerId`, a **login** id, set per person by the «تغيير المدير» action, a
  transfer or the job offer. The owner reports it empty for everyone. Its readers:

  | Reader | Uses it for |
  |---|---|
  | `leave-management/leave-requests/leave-request.service.ts` | the first step (`pendingManager`, else straight to HR), who may decide or open a request, the inbox, two reminders |
  | `attendance/regularizations/regularization.service.ts` | the first step of a punch correction, the inbox, the notice |
  | `performance/cycles/cycle-materializer.ts` | the default evaluator, before the department's manager |
  | `notification-rules/rule-bridge.ts` | «and their manager». It looks the login id up as an **employee** id, so it finds nobody: a bug this design removes. |
  | `employees/employee.service.ts`, `employee-file/employee-file.service.ts` | who is told about hires, files and ID expiry |
  | `employees/employee.repository.ts` | `findDirectReports` (the `/subordinates` read, the exit question), the list filter |
  | `announcements/audience-criteria.ts`, `attendance/status-officers/members.ts` | «المدير المباشر» as a filter |

- **Exits** ask what happens to direct reports (`DirectReportsDecisionSchema`: reassign to one person, or none), and a
  probation failure is refused while there are any. Promotion and transfer ask nothing. Only personnel actions change
  a person's job, department, section or branch (`employee-action.service.ts`).
- **Absences** are settled by the officers of a group (`attendance/status-officers`), who are named people. The module
  gives each officer's login a managed role that opens their page, and takes it back (`officer-role.ts`).

## 3. Shape of the solution

1. A box stores its line. The chart page shows it, and a button on the box edits it.
2. **One resolver** answers, for any employee, who their direct managers and their deciders are. It is computed when
   read and stored nowhere, like a group's membership.
3. Every reader in §2 asks the resolver instead of the field.
4. Absences: deciders settle their people's days on the officer's page; exception groups come first.
5. The five-answer question on personnel actions, and the personal lines its answers write.

### 3.1 Alternatives considered

| Choice | Alternative | Why not |
|---|---|---|
| Lines on the box row | A collection of lines keyed by box, in the HR module | A move or removal of a box must carry or guard its lines in the same transaction, and that write is the platform's. |
| Computed when read | Write each employee's manager on their file and refresh it | The answer changes with every hire, transfer, promotion, exit, account switch and chart edit, for people nobody touched. One missed refresh sends a request to somebody who no longer manages anyone. The company is about a thousand people: the whole answer is a few lean reads and one pass in memory. |
| A new personal-line field | Reuse `employment.managerId` | It is a login, so it cannot name a manager with no account, and job offers write it: a new hire's offer would shadow the chart. It becomes the last fallback (§4.3). |
| Exception groups win over the chart | The chart wins | He was told the group wins. It also keeps today's behaviour for every existing group. |

## 4. Design

### 4.1 The line on the box

`JobPlaceDoc` gains one field:

```ts
reporting?: {
  /** The box this one answers to in every branch without an exception; null until it is set. */
  toPlaceId: ObjectId | null;
  /** «أعلى الهيكل»: answers to nobody, on purpose (E-2). Then toPlaceId is null and there are no exceptions. */
  isTop: boolean;
  exceptions: { branchId: ObjectId; toPlaceId: ObjectId }[];   // each branch once
  version: number;                                               // 1 on the first save
} | null
```

A missing field reads as null. `ix_reporting_to` and `ix_reporting_exception_to` index the two target fields.

**The write** is `orgChartReporting.set(placeId, input, by)` in `platform/organization/org-chart/org-chart.reporting.ts`,
in one transaction that loads the chart through its session, as every chart write does:

- the box is live, and `input.basedOn` equals its `reporting.version` (0 when none), else `STALE_DOCUMENT`;
- every target is a live box and not the box itself (`REPORTING_TARGET_INVALID`); every branch is live and named once;
- the lines stay free of loops **in every branch**: for the company-wide lines and for each branch any box has an
  exception for, walking up from the saved box never comes back to it (`REPORTING_LOOP`, whose details name the jobs on
  the loop).

It audits the job title (`reportsTo`, old and new, as labels) and emits `OrgUnitChanged` for the job, so open charts
refresh. Two saves in the same instant on two boxes can still close a loop between them (each transaction sees the
chart without the other's write). The resolver stops at a box it has already visited, so nothing hangs, and the next
save of either box is refused until the loop is opened.

**Moves and removals** (`job-title.service.ts` and `planPlaces`):

- when a save removes one of the job's places and adds one **in the same department**, the row is updated in place: it
  keeps its id and its line, and its `position` goes back to null;
- a place that other boxes' lines name cannot be removed, by an edit or by deleting the job (`JOB_PLACE_HAS_REPORTS`,
  with how many). A stopped section or an inactive job hides its boxes and keeps their lines working, because their
  holders are still employed there.

### 4.2 An employee's own box

`boxOf(employee)` reads the chart's own fold (`indexOrgChart`), so an unlinked department row that the chart shows under
a catalog entry counts as that entry:

1. the employee's department row → its department entry; none → no box (`notOnChart`);
2. the live boxes of their job title in that department;
3. the one whose section entry equals the employee's (both may be none) → that box;
4. else, exactly one box in the department → that box: the title exists there once, whatever section was registered;
5. none → `notOnChart`; several → `ambiguous`.

### 4.3 The resolver

`apps/api/src/modules/hr/reporting-lines/reporting-tree.ts` is pure:
`resolveReporting(snapshot)` gives an object with `answerFor(employeeId)`, `directReportsOf(employeeId)` and
`decidedBy(employeeId)`. `reporting-snapshot.ts` loads the snapshot: the chart (`loadOrgChart`), the employed people as
a lean projection (id, code, names, status, job, department, section, both branches, login, the two manager fields) and
the active employee logins. No caller scope: a line is the company's rule, not the reader's grant.

`answerFor(E)`, with `b` = E's working branch:

1. **Personal line** to P, when P is still employed: direct = [P]. Deciders = [P] if able, else P's own deciders.
2. **Chart**: S = the superior box of E's own box for `b`. Direct = the holders of S working in `b`, or all its holders
   when there is none in `b`. For the deciders: at each level take the same set, keep the able ones; none → the superior
   box of S for the same `b`; stop at the top or at a box already visited.
3. **File**: `employment.managerId`, when steps 1 and 2 gave no direct manager **and the box has no line**: the employee
   that login belongs to. Today's behaviour for anybody who has one. A box whose line leads to a vacant job does not fall
   back to it.
4. Otherwise no direct manager and no decider: HR, as today.

E is never their own manager or decider at any level. The answer:

```ts
interface ReportingAnswer {
  source: 'personal' | 'chart' | 'file' | 'none';
  /** Why there is none, or why the direct manager is missing. */
  gap: 'notOnChart' | 'ambiguous' | 'noLine' | 'top' | 'vacant' | null;
  superiorPlaceId: string | null;
  direct: string[];      // employee ids, by code
  deciders: string[];    // employee ids, by code
}
```

A request loads the snapshot once (nine lean reads) and asks it as often as it needs. The nightly and boot jobs do the
same.

### 4.4 Endpoints

Under `/hr/reporting-lines`, all behind `reportingLine.manage` at organization scope except the last:

| Method and path | Does |
|---|---|
| `PUT /:placeId` | Sets a box's line: `{ toPlaceId \| null, isTop, exceptions, basedOn }`. |
| `POST /preview` | The same body with `placeId`, unsaved: the employees in that box, grouped by working branch and by direct managers, with the count, who receives the requests when a manager cannot act, and how many have a personal line. A loop answers as the save would. |
| `POST /:placeId/clear-personal` | Ends the personal lines of the employees in that box (PR 5). |
| `GET /employees/:id/reports` | An employee's direct reports: count, and id, code, name, job and branch of each. Behind `employee.manageActions` or `employee.exit`, within the caller's scope over the employee. |

`GET /platform/org-chart` gains, on each of a job's places, `id` and `reporting` (§4.1's shape, ids as strings).
The employee detail reads (`GET /hr/employees/:id`, the self-service profile) gain
`reporting: { source, gap, superiorJob, direct[], handledBy[] } | null`, each person as id, code, name, job title and
branch. List reads answer null and pay nothing.

### 4.5 What each reader does with it (PR 3)

`reportingService` wraps the snapshot: `decidersOf(employee)` (login ids), `isDecider(employee, userId)`,
`subjectsDecidedBy(userId)`, `directOf(employee)`.

| Reader | Now |
|---|---|
| Leave: first step | `pendingManager` when there is a decider, else `pendingHr`. A configured and staffed approval chain still comes first. |
| Leave: who may decide the manager step, open the request, see it in the inbox | any decider **now**, as the current manager is asked now; plus HR as today |
| Leave: notices and reminders | every decider |
| Punch corrections | the same three |
| Performance: default evaluator | the first decider in the employee's working branch, else the first decider, else the department's manager, else none |
| «and their manager» in notification rules | the direct managers' logins |
| Hires, files, ID expiry notices | the direct managers' logins |
| `/subordinates` and the exit question | `directReportsOf` |
| «المدير المباشر» as a filter (announcements, groups, the employees list) | the employees whose direct managers include the employee of the chosen login, as an id list |

A pending request whose last decider disappears stays `pendingManager`; HR decides it, as it can today.

### 4.6 Absences (PR 4)

**Who settles an employee's days:** if an active group covers them and has an able officer, its officers. Otherwise
their deciders. The officer reads and writes (`officer.service.ts`) take «my people» = the members of my groups + the
employees I decide for whom no such group covers. Every other rule of the page (the listing range, the direct window,
nobody settles their own day, the leave types offered) is unchanged.

**The page's key.** `officer-role.ts` gives the managed role to the logins of every group's officers. It now also gives
it to every login that decides for at least one employee outside such a group. Because one chart edit or transfer can
change this for people it does not name, the sync stops working person by person: `reconcileOfficerGrants()` computes
the whole set from one snapshot, compares it with who holds the grant, and writes the difference; a removal is checked
again against a fresh snapshot, as today. It runs at boot, after a group write, a line write, every applied personnel
action, a hire, and the login events that already call it. Runs are coalesced: one at a time, and at most one waiting.

**The morning reminder** counts the days each decider has waiting, as it does for officers.

**Exception groups:**

- `officerJobTitleIds: ObjectId[]` joins `officerEmployeeIds`. An officer by title, for a given member, is a holder of
  the title working in the member's branch, or any holder when that branch has none: §1.3's rule.
- **New names are titles.** A save may keep or remove people already named and may not add one
  (`STATUS_OFFICER_PERSON_NOT_ALLOWED`). A group needs at least one title or one remaining person.
- A caller may not add a title they hold (`STATUS_OFFICER_SELF_APPOINTMENT`, today's rule).
- `coversLeave: boolean`. Missing reads as false (E-1). When true, the group's able officers take the manager step of
  its members' leave, before the deciders of §4.5.
- The page becomes «مسؤولو المواقف والإجازات». The editor picks titles, each with its current holders and whether they
  have an active account; people named earlier are shown as today with only ✕.

### 4.7 Personnel actions and personal lines (PR 5)

`employment.personalManagerId: ObjectId | null` (an **employee**), indexed with status.

**The question.** A promotion, a transfer, a change of operating branch and every exit carry an optional
`reports` decision:

```ts
{ follow: true }                  // «تنتقل معه» — not on an exit
{ toEmployeeId: string }          // «تبقى للمسمى، لشاغل آخر له» or «تنتقل إلى موظف بمسمى آخر»
{ leaveVacant: true }             // «تبقى للمسمى شاغرًا»
```

- The dialog reads `GET /hr/reporting-lines/employees/:id/reports` and shows the question when there are any. The two
  answers that name a person are two choices in the dialog (holders of the same title, or a search) and one shape on
  the wire.
- The server requires it (`REPORTS_DECISION_REQUIRED`, with the count) when the employee has direct reports and the
  action changes their box or working branch, or is an exit. An answer nobody needed is ignored.
- `toEmployeeId` must be a serving employee, not the employee themselves and not one of the reports being moved.
- It is applied with the action, on its effective date, to the reports of **that** day. If they have reports then and
  the action carries no answer (they had none when it was scheduled), it is applied as `leaveVacant`: the chart answers
  for them, so nobody is orphaned and the action does not fail.
- Applying: `follow` and `toEmployeeId` write `personalManagerId` on each report, except where the chart alone already
  gives exactly that one person after the action. `leaveVacant` clears the personal lines that named the employee and
  leaves the rest to the chart. The action's change list records the decision and the count.
- A probation failure takes the same decision instead of being refused.
- The exit's present `directReports` shape stays accepted, so exits already scheduled still apply.

**A report's own move** (E-5): an action that changes an employee's box or working branch clears their own
`personalManagerId` and records it.

**«تغيير المدير»** sets the personal line: `managerEmployeeId`, any serving employee, or null for «الرجوع إلى تبعية
الشجرة». The present `managerId` shape stays accepted for actions already scheduled and is mapped to the login's
employee.

**Clearing.** A personal line outlives the vacancy that caused it: when the job is filled again, its people still
answer to the person they were given to. The line dialog says how many of the box's employees have one, with
«إعادتهم إلى الشجرة» (`clear-personal`).

### 4.8 Screens

As the approved sample. Strings are formal Arabic and in `i18n.ts` with English.

- **Chart** (`ChartBoard.tsx`): under each job, «يتبع: {job}», or «أعلى الهيكل», or «بدون تبعية» in amber; and the button
  at the end of the box, for holders of `reportingLine.manage`, in and out of edit mode. The card's header counts the
  boxes without a line. On a phone the same rows, in the indented tree.
- **Line dialog**: «يتبع المسمى» (a searchable list of every shown box, each with its department and section, less the
  box itself; plus «أعلى الهيكل: لا يتبع أحدًا»), «استثناءات الفروع», and the preview, refreshed as the draft changes.
- **Profile** (`EmploymentView.tsx`): the managers with their job and branch; «شاغر» with the superior job and who
  receives the requests; the badge «تبعية خاصة»; or the reason there is none.
- **Personnel action dialogs**: the amber question panel, shared by all four.
- **Groups page**: §4.6.

## 5. Edge cases

| Case | What happens |
|---|---|
| The superior box has holders in three other branches and none here | All three are direct managers and any one decides. |
| The branch's only holder is suspended | They are still the direct manager on the profile; requests go up a level. |
| A manager's box answers, by exception, to one of their own reports' boxes in one branch | Refused as a loop in that branch. |
| Two people hold the superior box in the branch and one leaves | The question is still asked. «تبقى للمسمى، لشاغل آخر له» with the colleague writes nothing: the chart already gives them. |
| The employee is in two groups | Any able officer of either, as today. |
| A group whose titles are all vacant | It has no able officer, so the chart answers. |
| A department not linked to the company list | Its people have no box; `gap: 'notOnChart'`. |

## 6. Security

- `reportingLine.manage` is asked at organization scope on every route: a line reaches every branch.
- A holder can make their own job the superior of others. Refusing it would stop a department head from arranging their
  own department, and the audit names who saved every line. It is the same exposure as `managerChange` today.
- Nobody decides their own leave, punch correction or day: the subject checks of each module are unchanged and run after
  the resolver.
- The preview and the reports list show names, codes, jobs and branches, nothing else from the file.

## 7. Release

- No migration. Boxes have no line, no employee has a personal line, and every group has `coversLeave` missing, so each
  release changes nobody's requests until somebody sets a line.
- `reporting-line-grants.ts` hands `reportingLine.manage` once to every role and delegated grant holding
  `attendance.manageStatusOfficers`, under a versioned run key (`go-live:hr-reporting-line-grants:v1`), as
  `status-officer-grants.ts` does.
- Rolling back a release leaves fields that nothing reads.

## 8. Testing

- **Unit** (`reporting-tree.spec.ts`): §4.2's five steps; §4.3 for each source, branch-first, several holders, vacant
  and unable levels, exceptions at an upper level, loops, self; `directReportsOf` and `decidedBy` agree with
  `answerFor` over a generated company. `planPlaces`' in-place move. The loop check, per branch.
- **Integration**: the line write (stale, loop, removed target, audit); the profile; leave through a chart manager to
  HR, with two holders and with a vacant box; a punch correction; the officer's page through the chart, a group taking
  precedence, the grant given and taken after a line edit and after a transfer; the groups' title officers and
  `coversLeave`; each answer to the question on each action, immediate and scheduled; permissions.
- **Web**: the rows, the dialog and its preview, the profile's states, the question panel, the group editor.

## 9. Delivery plan

One pull request each, merged when CI is green. Each keeps the tree releasable, because `main` deploys itself.

| PR | Holds |
|---|---|
| 1 | §4.1 to §4.4 without `clear-personal`: storage, the write, moves and removals, the resolver, preview, profile DTO, the permission and its one-time grant. ADR-046. API and contracts only. |
| 2 | §4.8's chart, line dialog and profile. From here the owner can fill the chart in and see managers appear. |
| 3 | §4.5: every reader. From here a line routes leave and punch corrections. |
| 4 | §4.6: absences and the groups page. |
| 5 | §4.7: the question, personal lines, «تغيير المدير», `clear-personal`. |

Documents updated with the PR that changes them: `leave-management-design.md` (routing), the status-officers design
(officers by title, `coversLeave`, the chart), `org-chart-design.md` (§1.4's "describe only"), the permission matrix,
`CHANGELOG.md`.

## 10. Review

To be recorded.
