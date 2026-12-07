# IT — Employee tasks («مهمات الموظفين», FR-23)

**Status:** DRAFT, reviewed in two rounds of fresh-context review (§12). The owner asked for the
page on 2026-12-07 and answered four questions about it (§1.1). Later that day he asked for two
more things: a task should read like a post, with comments and screenshots, and each person should
move the task through steps (§1.2). The other choices are the author's defaults (§1.3). The message
that presents this design names them to him, and the build proceeds on them; any he overturns is
changed in this document and in the code.

This document is the Design Review that the frozen IT design ([it-module-design.md](it-module-design.md),
header) requires for "any deviation or discovery that needs an architectural change". Here those
are, each with the section of the frozen design it amends (§10):
- the first repository whose `own` scope also matches the assignees (`hasAssignees`), with a read
  rule that joins two keys' scopes (frozen §2, §7);
- Employee Self-Service widened with an IT key (frozen §1, §7);
- IT's first notifications, sent directly after the commit rather than from an event subscription
  (frozen §8.2);
- an IT upload route for a new kind of file (frozen §1, Files row).

## 1. The request, the decisions and the defaults

### 1.1 What the owner asked and decided

**The problem.** Managers in every department hand work to their people, and today ECMS keeps no
record of it. Nobody can see who was asked, which step each person has reached, or whether a
manager accepted the result. The owner wants that record inside ECMS. The person doing the work
reports their step; the manager, not the worker, says when it is really finished.

**The request** (2026-12-07): «عايز ازود Page جديدة فى الـ IT فيها المدير او رئيس القسم او مشرف كل
إدارة .. يقدر يدى Tasks للأشخاص التابعين ليه .. حاجة زى Trello كدا .. والشخص يدى موقفه خلصها ولا لأ
.. بس فى النهاية لازم المدير او المسئول يقول فعلاً هى خلصت ولا لأ .. وطبعاً بختار الموظف اللى بيقوم
بالدور دا او اكتر من واحد — اسمها مثلاً Employee Tasks أو مهمات الموظفين — وأقدر كمان أحدد هو شغال
على أى برنامج من البرامج المسجله على ECMS».

In English: a new IT page where the manager, the section head or each department's supervisor
gives tasks to the people under them, on a Trello-like board. The person says whether they
finished, but in the end the manager or the person responsible says whether it is really finished.
A task goes to one person or several. The page is called «Employee Tasks» or «مهمات الموظفين», and a
task can name the program the person is working on, from the programs registered in ECMS.

**His four answers** (2026-12-07). Each question offered a recommended answer and alternatives with
their costs, and he chose the recommended answer every time:
1. **Who may give tasks to whom: «بالصلاحية والنطاق»** (by grant and data scope).
   - **Set aside:** the employee's direct-manager field, which many employee records leave empty,
     and "anyone to anyone", which no manager could rely on.
   - **His standing rule for authorization:** «الأفضل ما نعتمدش على خانة Manager الموجودة في
     Employee كمرجع أساسي للـauthorization. المرجع الأساسي يكون Department + Branch + Role/Scope +
     Delegated Permissions» ([approvals.ts](../../packages/contracts/src/platform/approvals.ts)). In
     English: do not use the employee's Manager field as the basis of authorization; use department,
     branch, role and scope, and delegated permissions.
2. **The programs are «سجل البرمجيات في IT»**, the IT software register: «البرمجيات» at
   `/it/software`, collection `it_software_products`.
   - **Set aside:** ECMS's own modules, which are not something an employee "works on" in this
     sense, and free text, which no filter could group.
3. **«مهمة واحدة وكل واحد موقفه»:** one task with several assignees, each with their own step,
   which the manager confirms once or returns.
   - **Set aside:** a copy of the task per person. That gives N records to follow and N
     confirmations for one piece of work.
4. **«كل موظف عنده حساب»:** every employee who has an ECMS login sees the tasks given to them, through
   self-service.
   - **Set aside:** "only people given a role", which would need a role for every employee before
     any of them could see a task.

### 1.2 His second message: a post, comments, screenshots, steps

The same day: «وعايز الـ Task تبقى شبه Post كدا وتحتها Comments ويقدر يرفع Screen shots وهكذا —
وكل Task يبقى فيها خطوات مثلاً استلمت التاسك .. شغال عليها .. مؤجله .. منتهيه .. وهكذا».

In English: a task should read like a post, with comments under it, and people can upload
screenshots. Each task has steps, for example "I received the task", "I'm working on it",
"postponed" and "finished".

What this means here:
- **The task opens as a post** (§3.4). It shows who posted it, the text and its screenshots, and
  the comments follow underneath, each of which may carry screenshots too. Every step change appears
  in the same thread.
- **Each assignee moves through his four steps** (§2.2): received, working on it, postponed (with a
  reason), finished. Then the manager confirms the task or returns it.

### 1.3 The author's defaults

Each item says what was chosen, the alternative, and what the alternative costs.

1. **What a task holds.**
   - **Chosen:** a title, a description, one to twenty assignees, an optional program, an optional
     due date, and a code (`TSK-00001`) so people can refer to it.
   - **Alternative:** add priorities, labels and checklists inside a task. None was asked for, and
     each adds a field, a filter and a vocabulary; a follow-up can add them.
2. **A first step, «لم تُستلم بعد» (not received yet),** before his four. The board then shows who
   has not opened the task yet. The alternative is to start every assignee at «تم الاستلام»
   (received), but then "received" would say nothing.
3. **Postponing needs a reason.**
   - Without one, the manager knows the work stopped but not why.
   - Finishing takes an optional note.
   - The alternative is an optional reason, which would often be left empty.
4. **Who confirms («المدير او المسئول»).** The creator, or anyone holding the assign key at the same
   level as the creator or a wider one, provided it covers every assignee (§5.2). For example, a
   department manager can stand in for a section head who is away. A section head cannot take over
   a task their department manager gave.
   - **The alternative, the creator alone,** leaves the task stuck when the creator is away or
     leaves.
   - **The alternative of any covering holder** would let a narrower key override a wider one.
5. **Nobody confirms their own work.**
   - The creator cannot assign themselves («للأشخاص التابعين ليه»: to the people under them).
   - A person who is an assignee on a task never acts as its manager.
   - The alternative would let one person both do the work and accept it.
6. **Confirming needs every assignee at «منتهية»** (finished). A manager who wants to close a task with
   an absent assignee first removes that assignee. The alternative, confirming over unfinished
   parts, would record as done work that nobody reported.
7. **Returning** («لم تنتهِ — إعادة») needs a note. The manager picks which finished assignees go back to
   «جارٍ العمل عليها» (working on it); by default, all of them. The alternative, returning everyone,
   would send back people whose part was fine.
8. **Confirmed and cancelled are final.** A confirmed task is not reopened; a new task is created
   instead. The alternative, reopening, would let the record of what a manager accepted change after
   the fact. No route deletes a task, a step or a comment.
9. **Who sees a task.** A task is visible to anyone whose key reaches at least one of its assignees
   (§5.1), so a department manager sees a task that mixes their people with another department's.
   The alternative is to show it only when every assignee is in reach. Then a manager would not see
   tasks their own people work on.
10. **Notifications, in-app** (and phone push where the person allowed it), not email. Four acts
    notify (§7.5):
    - a task given;
    - every assignee finished;
    - a task returned;
    - a new comment, in-app only.

    **Alternatives:**
    - email needs addresses, which are optional on an employee login;
    - notices for postponed, confirmed and cancelled tasks can be added if he wants them; each adds
      noise to every assignee.
11. **The picker lists only active employee logins** inside the assigner's scope, never the assigner.
    It names each with their employee code («يظهر هنا من لديهم حساب على ECMS فقط»: only people with
    an ECMS login appear here). An employee without a login cannot be given a task. The alternative,
    listing them greyed out, would show people nothing can be done for.
12. **The page lives in the IT section of the sidebar,** as he asked («فى الـ IT»). Every employee login
    therefore gets an IT section holding this one page; the IT home shows such a reader only its chip.
    The alternative is a self-service entry, outside IT.
13. **Closed tasks are read-only.** Nobody can comment on or add screenshots to a confirmed or cancelled
    task, and the thread stays as it was when the task closed. The alternative, comments after
    closing, would let a "thank you" thread grow under every finished task.
14. **«مكتملة» on the board holds 30 days** of confirmed tasks; a search reaches older ones. The
    alternative, every confirmed task, would grow the board without end.
15. **A screenshot posted by mistake can be removed** by whoever posted it, or by a manager, while the
    task is open; its place shows «أُزيلت الصورة» (image removed). The alternative, no removal, would
    keep a sensitive screenshot in front of every reader.
16. **Comments are for the people on the task:** the creator, the assignees and the managers. Someone
    who can read a task only through a wider view key reads it and does not comment. The
    alternative would let anyone with a wide view key post on every task in their scope and notify
    all its assignees.
17. **The owner's role words map to scopes** like this: «رئيس القسم» (section head) at `section`,
    «مشرف كل إدارة» (each department's supervisor) and «مدير الإدارة» (department manager) at
    `department`, «المدير» (the manager) at `department` or `branch`.

## 2. Words

### 2.1 Roles on a task

| Word | Meaning |
|---|---|
| creator | the person who created the task, holding the assign key at the time; `creatorScope` records that key's scope then |
| assignee («المكلَّف») | a person the task is given to; 1–20 per task |
| manager («المسؤول عن المهمة») | a role on one task, not a job title: the creator while they hold the assign key, or a holder of the assign key at `creatorScope` or wider that covers every assignee (§5.2); never an assignee of that task |
| participant | the creator, an assignee or a manager |
| reader | anyone who may open the task (§5.1) |
| employee login | a user account with a linked employee (`user.employeeId` set) and `status: 'active'` |

Job titles keep their own words: section head «رئيس القسم», department manager «مدير الإدارة»,
branch manager «مدير الفرع». A task is *closed* when it is confirmed or cancelled.

### 2.2 Steps and task statuses, with their labels

**An assignee's step** (`assignees[].step`):

| Value | Shown about anyone | The assignee's own button | Notes |
|---|---|---|---|
| `pending` | «لم تُستلم بعد» — Not received yet | — | the first step; nobody moves back to it |
| `received` | «تم الاستلام» — Received | «استلمت المهمة» — I received it | |
| `working` | «جارٍ العمل عليها» — Working on it | «أعمل عليها» — I'm working on it | |
| `postponed` | «مؤجلة» — Postponed | «تأجيل» — Postpone | needs a reason (`note`, 1–500) |
| `finished` | «منتهية» — Finished | «أنهيتها» — I finished it | optional `note` (≤ 500) |

The button speaks in the first person, because only the assignee presses it. The label shown to
everyone else describes the work, so a manager never reads «أنهيتها» (I finished it) beside someone
else's name.

**A task's status** (`status`), which is also its board column. The last column summarises the rule
below; the rule is the normative one.

| Value | Column label | In short |
|---|---|---|
| `new` | «جديدة» — New | nobody has received it |
| `received` | «تم الاستلام» — Received | received, but nobody working, postponed or finished |
| `inProgress` | «قيد التنفيذ» — In progress | someone working, or some but not all finished |
| `postponed` | «مؤجلة» — Postponed | someone postponed and nobody working |
| `awaitingConfirmation` | «بانتظار التأكيد» — Awaiting confirmation | every assignee finished |
| `confirmed` | «مكتملة» — Done | a manager confirmed it |
| `cancelled` | «ملغاة» — Cancelled | a manager cancelled it; a column only when «عرض الملغاة» is on |

**The derived-status rule** (`deriveItEmployeeTaskStatus` in the contracts, the only copy, used by
the API and the web) applies while a task is not closed. The first case that holds wins:
1. every assignee `finished` → `awaitingConfirmation`;
2. any `working` → `inProgress`;
3. any `postponed` → `postponed`;
4. any `finished` → `inProgress`;
5. any `received` → `received`;
6. otherwise → `new`.

So a task where one person finished and another postponed shows as postponed: it is waiting on
someone.

### 2.3 Other labels

Every string goes into the `it.employeeTasks.*` keys of the shared
`apps/web/src/platform/localization/i18n.ts`, in English and formal Arabic.

| Where | Arabic | English |
|---|---|---|
| page | «مهمات الموظفين» | Employee tasks |
| the assign key | «إسناد المهام إلى الموظفين» | Assign tasks to employees |
| the view key | «عرض مهمات الموظفين» | View employee tasks |
| view `assignedToMe` | «المسندة إليّ» | Assigned to me |
| view `createdByMe` | «التي أسندتها» | Created by me |
| view `all` | «كل المهام» | All tasks |
| filter | «عرض الملغاة» | Show cancelled |
| new task | «مهمة جديدة» | New task |
| edit | «تعديل» | Edit |
| confirm | «تأكيد الإنجاز» | Confirm done |
| return | «لم تنتهِ — إعادة» | Not done — return |
| cancel | «إلغاء المهمة» | Cancel task |
| awaiting the reader | «بانتظار تأكيدك» | Awaiting your confirmation |
| add image | «إضافة صورة» | Add image |
| removed image | «أُزيلت الصورة» | Image removed |
| closed | «المهمة مغلقة» | This task is closed |
| stale | «تغيّرت المهمة — أُعيد تحميلها» | The task changed — reloaded |
| suspended login | «الحساب موقوف» | Account suspended |
| cannot open tasks | «لا يمكنه فتح المهام» | Cannot open tasks |
| picker hint | «يظهر هنا من لديهم حساب على ECMS فقط» | Only people with an ECMS login appear here |
| refused drop | «لا يمكن نقل مهمة لست مكلَّفًا بها» | You cannot move a task you are not assigned to |
| refused drop (manager) | «يؤكّد المسؤول المهمة أو يعيدها من «بانتظار التأكيد» فقط» | A manager confirms or returns a task only from «Awaiting confirmation» |
| one of several finished | «سُجّل أنك أنهيتها — بانتظار الباقين» | Recorded as finished — waiting for the others |
| unreadable image | «تعذّرت قراءة الصورة» | The image could not be read |
| empty, assigned to me | «لا توجد مهام مسندة إليك» | No tasks are assigned to you |
| empty, created by me | «لم تُسند مهام بعد. اضغط «مهمة جديدة» لإسناد مهمة» | You have not assigned any tasks. Press «New task» to assign one |
| no longer available | «هذه المهمة لم تعد متاحة لك» | This task is no longer available to you |

The page's name uses «مهمات», as the owner wrote it; sentences use «المهام». Both are correct plurals.

## 3. What the user sees

`/it/employee-tasks`, «مهمات الموظفين», in the IT section of the sidebar, with the existing `clipboard`
icon, after «شبكة أجهزة البصمة». A task opens at `/it/employee-tasks/:id`, as a ticket opens at
`/it/tickets/:id`.

### 3.1 The header

The header carries the title, the IT breadcrumb, and «مهمة جديدة» for holders of the assign key.
Under it:
- **Three views.** A view only narrows what the server already allows; it is never a permission
  boundary.
  - «المسندة إليّ» (`assignedToMe`): the tasks the reader is an assignee of. It is the default for a
    reader without the assign key.
  - «التي أسندتها» (`createdByMe`): the tasks the reader created. It is shown to anyone who created a
    task.
  - «كل المهام» (`all`): every task the reader may open (§5.1). It is shown to holders of the assign
    key, or of the view key above `own`, and is the default for assign-key holders, so a covering
    manager sees «بانتظار تأكيدك» without switching.
- **Filters:**
  - a search in the title or the code (at least 2 characters);
  - program;
  - assignee (in «التي أسندتها» and «كل المهام»);
  - «عرض الملغاة».
- **Where the options come from.** The program and assignee lists come from the cards the board
  returned, so they need no software or people grant.
- **Memory.** Filters and the view stay in the URL and are remembered, as on IT's other lists.

### 3.2 The board

The board has six columns (§2.2), each with its count. It scrolls sideways on a narrow screen; on a
phone (under 640 px) the columns stack.
- «مكتملة» holds the tasks confirmed in the last 30 Cairo days.
- A search reaches every task, of any age.
- With «عرض الملغاة», cancelled tasks appear as a seventh column at the end.

**Each card shows:**
- the code and the title;
- the program as a chip, when there is one;
- the due date, in red once its Cairo day has passed and the task is not closed;
- each assignee's initials, with a dot in their step's colour;
- a «مؤجلة» flag when any assignee postponed;
- the number of comments and of images;
- «بانتظار تأكيدك» when the reader may confirm it;
- for an assignee, a small button for the step after their current one, in the order «استلمت المهمة»
  → «أعمل عليها» → «أنهيتها». A postponed assignee is offered «أعمل عليها». The card may already sit
  in the column that button leads to, when other assignees got there first.

### 3.3 Drag and drop

Cards can be dragged, as in Trello. Every move is also a button, for the keyboard and for phones.
Nobody is both an assignee and a manager of one task (§1.3 item 5), so a drop has one meaning:
- **an assignee** dropping the card on a column sets their own step:
  - «تم الاستلام» → `received`;
  - «قيد التنفيذ» → `working`;
  - «مؤجلة» → `postponed`, and asks for the reason;
  - «بانتظار التأكيد» → `finished`, and offers the note;
- **a manager** dropping a card from «بانتظار التأكيد»:
  - on «مكتملة» confirms it;
  - on «قيد التنفيذ» returns it, and asks for the note and for who goes back;
- **anything else** is refused, with one of the two "refused drop" messages (§2.3).

When one assignee of several finishes, the card may stay where it is, and the toast says «سُجّل أنك
أنهيتها — بانتظار الباقين».

### 3.4 The task page: a post and its thread

`/it/employee-tasks/:id` reads top to bottom:
1. **The post:**
   - the creator's name and the time it was posted;
   - the code, the title, the description, the program and the due date;
   - its images, as thumbnails, each opening full size.
2. **The people:** each assignee with their step, its time and its note.
   - «الحساب موقوف» marks a login that is no longer active.
   - «لا يمكنه فتح المهام» marks someone who no longer holds the view key (§9).

   Either way, a manager knows to remove that person before confirming.
3. **The reader's actions:**
   - an assignee: the step buttons;
   - a manager: «تأكيد الإنجاز», «لم تنتهِ — إعادة», «تعديل» and «إلغاء المهمة».
4. **The thread,** oldest first:
   - comments, each with its author, time, text and images;
   - between them, one-line entries for every step, edit, return, confirmation, cancellation and
     removed image («أحمد علي: جارٍ العمل عليها · 10:42»).
5. **The comment box,** for participants only (§1.3 item 16):
   - text and up to six images;
   - images can be picked, dropped onto the box, or pasted from the clipboard (Ctrl+V);
   - on a closed task the box is replaced by «المهمة مغلقة».

### 3.5 Creating, editing and images

**The create dialog** holds:
- the title and the description;
- the assignees: a multi-select people picker, searched on the server, each person with their
  employee code;
- the program: IT's `SoftwareProductPicker`;
- the due date (a native date input);
- up to ten images for the post, picked, dropped or pasted.

**Images upload one at a time,** each with its own progress:
- the post's images right after the task is saved;
- a comment's right after the comment is posted.

If an image fails, the task or comment still stands. The dialog or composer says which image
failed and offers «إضافة صورة» to try again, for 30 minutes after the post or comment was made.

**Editing** changes the text, the program, the due date and the assignees. It does not change images:
a later image goes in a comment.

### 3.6 Empty states

The texts are in §2.3:
- «المسندة إليّ» with nothing;
- «التي أسندتها» with nothing;
- a task the reader can no longer open, for example one they were removed from.

## 4. Choices considered

| Choice | Taken | Set aside, and why |
|---|---|---|
| Where tasks live | a new collection | **The help-desk tickets** (`it_tickets`). A ticket is a request to IT: a requester, a technician department, an SLA, one technician, the `itTicket.*` grants. A task goes from a manager to their people in any department, with several assignees each on their own step, and a manager's confirmation. Bending tickets would change what their grants and SLA mean. |
| The confirmation step | a manager action on the task | **The platform approval engine** (`approvals.ts`). It models a chain of approvers per request type, at unit, department, branch or organization level, with no section level. Here one manager confirms once, and a return goes back to the same people. An approval request per task would add a second record and a second inbox for one click. |
| One task, or one per person | one task, `assignees[]` | One copy per person: the owner's answer 3 chose against it (N records and N confirmations for one piece of work). |
| Each assignee's unit | copied from their login when assigned | **A live lookup on every read.** The data scope has to filter in the task query itself, on `assignees.*`; a live lookup is a join on every board read. *The cost of the choice:* a transferred assignee stays under their old unit on that task (§9). |
| The program | a snapshot (id, name, publisher) | **A bare reference.** Every reader would then need a software grant to see the name. *The cost of the choice:* a later rename in the register does not reach old tasks. |
| Screenshots | IT's own upload route, one image per request, with a file authorizer | **The platform Files upload** that tickets use. It needs `file.create` and `file.view`, which self-service does not hold, and any employee may post screenshots here. Vehicle checks set this precedent (`it/vehicle-checks/vehicle-check-files.ts`). **A multi-image request per comment** was also considered. It needs a new multi-file intake that holds up to 90 MB in memory, and it fails all-or-nothing on a phone. One image per request reuses IT's existing intake. |
| Notices | sent directly after the commit, best effort | **A subscription to the task's events.** It would add a handler and a retry path for four notices. A lost notice costs a reader a 30-second wait (§7.5), not a lost decision. The events themselves go through the outbox (§7.5). |
| Live updates | everyone's page reads again every 30 s while visible, on focus, and when a notification arrives | **A realtime topic.** Rooms are per topic and branch (`platform/realtime/realtime-rooms.ts`). The self-service readers, who are most readers, join no room at `own`. A topic would serve only the managers, who poll anyway. The fingerprint pages are polled for the same reason. |
| Where the page lives | IT, as the owner said | **Self-service** (§1.3 item 12). It would hide the page from the place he named. |

## 5. Grants and rules

### 5.1 Grants and the read rule

One resource, `itEmployeeTask`, «مهمات الموظفين», on the page `it.employee-tasks`:

| Key | What it allows |
|---|---|
| `itEmployeeTask.view` («عرض مهمات الموظفين») | Open the tasks one created or is an assignee of, at any scope. Above `own`, also read every task with at least one assignee in that scope. Report one's own step, and comment as a participant. |
| `itEmployeeTask.assign` («إسناد المهام إلى الموظفين») | Create tasks for the employees this key covers (§5.2). Manage the tasks one created, and the tasks one covers as a stand-in. Read every task with at least one assignee in this key's scope. Search the people the dialog offers, and the software list. |

**Data scope,** as ECMS defines it (`apps/api/src/shared/types/index.ts`,
`apps/api/src/shared/base/org-scope-match.ts`):
- A grant is held at one of five scopes, from narrowest to widest:
  - `own`: the records one created or is an assignee of;
  - `section`: the holder's own section (`ScopeSelector` carries one section);
  - `department`: the departments the holder's grants reach;
  - `branch`: the branches the holder's grants reach;
  - `organization`: everything, narrowed to the branch picked in the command bar.
- Sections sit inside departments, and departments inside branches.
- A missing unit on either side never matches (`NEVER_MATCH`).

**The read rule.** A reader may open a task when any of these holds:
- they created it, or are one of its current assignees;
- one assignee is inside their view key's scope;
- one assignee is inside their assign key's scope.

The repository applies this as one `$or`. Its parts are:
- the `own` match (`createdBy` or `assignees.userId`; `hasAssignees: true`);
- the base repository's hierarchical filter (`scopeFilter`) for each key held above `own`. The
  repository declares `branchField: 'assignees.branchId'`, `departmentField:
  'assignees.departmentId'` and `sectionField: 'assignees.sectionId'`.

The base repository applies one selector, which is either `own` or hierarchical
(`apps/api/src/shared/base/base.repository.ts`, `scopeFilter`). The union is therefore built here.
With a single selector, a department manager whose view key comes from self-service at `own` would
not see a section head's task, and a creator whose assign key is wider than `own` would lose sight
of their own tasks.

Each hierarchical part matches one field (`assignees.branchId`, `assignees.departmentId` or
`assignees.sectionId`), so a match always comes from one assignee.

**Self-service.**
- **The widening.** Employee Self-Service is widened with `itEmployeeTask.view` on every start, by
  `rbacService.addSystemRoleGrants('employee-self-service', …)`, as HR's loans do
  (`apps/api/src/modules/hr/employee-loans/ess-grants.ts`, called from `hr.seed.ts`). The widening
  needs the role to exist. HR's seed creates it, and HR is registered before IT
  (`apps/api/src/modules/index.ts`).
- **Who holds it.** Every employee login is given the role, at `own`, when the login is linked
  (`apps/api/src/modules/hr/employee-management/employees/employee.service.ts`), without an
  administrator assigning it. Through self-service alone, an employee opens only the tasks they
  created or are assigned.
- **The cost.** The role is widened again on every start, so an administrator cannot take the page
  away from employees by editing it; turning it off is a code change.
- **HR's list.** HR keeps its own list of self-service keys (`hr/ess-grants.spec.ts`); IT's key
  stays out of it, and IT's own spec pins that IT's widening runs (§11).

**The assign key.** No role is seeded with it. Super-admin holds every key; the owner, or an
administrator he asks, gives it in a role at the scope of §1.3 item 17. The same role should also
grant `itEmployeeTask.view` at that scope, because the page's route is guarded on the view key
(§7.4); every employee already holds it at `own`. At `own` the assign key covers nobody: the picker
is empty and a create is refused.

### 5.2 Who covers whom, and who manages

**`assignCovers(ctx, assignee)`** decides whether the caller's assign key reaches one assignee's
stored placement:
- `section`: the holder's section and the assignee's `sectionId` are both set and equal;
- `department`, `branch`, `organization`: `keyCoversUnit(ctx, 'itEmployeeTask.assign',
  assignee.branchId, assignee.departmentId)`. This is the function behind `keyReachesBranch`, which
  IT's asset moves use; here it is called with the assignee's department too;
- `own`: never;
- an assignee with no `branchId` is covered only at `organization`.

`keyCoversUnit` returns false for `section`, which is why the section case is spelled out.

**A reader manages a task** when all of these hold:
- they hold `itEmployeeTask.assign`;
- they are not one of its assignees;
- they are the creator, or their assign key's scope is `creatorScope` or wider and `assignCovers`
  holds for every assignee.

**Choosing assignees** (create and edit) uses the picker's own read. It reads the added people
through `userService.list` under the assign key's selector:
- `kind: 'employee'` and `status: 'active'`, with the caller excluded (`excludedIds`);
- the ids asked for (`holderIds`).

A person missing from the answer is refused, and so is one who does not hold
`itEmployeeTask.view` (`rbacService.getEffectivePermissions`, at most 20 calls). At `own` the read
is not run: nobody can be chosen.

**Other rules:**
- reporting a step needs the caller to be an assignee;
- commenting needs a participant, on a task that is not closed;
- an image needs, on a task that is not closed:
  - for the post, the creator, within 30 minutes of creating the task;
  - for a comment, its author, within 30 minutes of posting it;
- removing an image needs, on a task that is not closed, the person who posted it or a manager.

### 5.3 Step and manager rules (pure, `employee-task-rules.ts`)

**An assignee's step.**
- An assignee moves between `received`, `working`, `postponed` and `finished`, in any order, while
  the task is not closed. Nobody moves back to `pending`.
- `postponed` needs a `note` of 1–500 characters; `finished` takes an optional `note` of up to 500.
- After every step the task's status is derived again (§2.2).

**A manager's actions:**

| Action | Allowed from | Effect |
|---|---|---|
| confirm (`note`, optional, ≤ 500) | `awaitingConfirmation` | → `confirmed`; `confirmedBy`, `confirmedByName`, `confirmedAt`, `confirmNote` set |
| return (`note` 1–500; `assigneeUserIds`, default every finished assignee) | `awaitingConfirmation` | the named assignees → `working`; the status is derived again |
| cancel (`note` 1–500) | any status but `confirmed` or `cancelled` | → `cancelled`; `cancelledBy`, `cancelledByName`, `cancelledAt`, `cancelNote` set |
| edit | any status but `confirmed` or `cancelled` | title, description, program, due date, assignees. The assignees sent are the whole new list: an added assignee starts at `pending`; a removed one leaves the task, and their thread entries stay. The status is derived again. |

**The guards:**
- a task always keeps at least one assignee;
- the same person is never on a task twice;
- the creator is never an assignee;
- every added assignee passes "Choosing assignees" (§5.2) at the time of the edit;
- people already on the task stay, even if they have moved since.

### 5.4 Concurrency

- **Every write to the task document** runs in one `unitOfWork`:
  1. load the task;
  2. check the rule;
  3. write it with its version (`__v`);
  4. append the thread row;
  5. audit, as tickets do inside theirs (`apps/api/src/modules/it/tickets/ticket.service.ts`).

  The exceptions are below.
- **An edit** carries the `version` the form was opened on. If someone changed the task since, the
  edit gets `StaleDocumentError` (409): the page reloads the task, keeps the form's text, and says
  «تغيّرت المهمة — أُعيد تحميلها».
- **Step reports and manager actions** carry no version. They act on the task as it is now, so the
  server re-reads it and tries again on a stale write, up to three times. That is the retry of
  `apps/api/src/modules/fleet/fuel-cards/number-repair/number-repair.service.ts`. After the third
  stale write the caller gets 409. Two assignees reporting at the same moment both succeed.
- **A comment** inserts its thread row and, in the same transaction, updates the task with a
  condition: `{ _id, status ∉ {confirmed, cancelled} }`, `$inc: { commentCount: 1 }`, `$set:
  { lastActivityAt }`. That update does not touch `__v`.
  - If it matches nothing, the task closed in the meantime, and the comment is refused
    (`IT_EMPLOYEE_TASK_CLOSED`).
  - A write conflict with a concurrent step is retried by the transaction.
- **An image** is linked with one conditional `$push` (§7.3). It too leaves `__v` alone, so images
  never make an edit stale.

## 6. The record

### 6.1 `it_employee_tasks`

| Field | Type | Notes |
|---|---|---|
| `code` | string | `TSK-00001`, from `nextSequenceValue('employeeTask:global')` (frozen §2.1); unique (`ux_code`) |
| `clientRequestId` | string (UUID) | sent by the create form; unique with `createdBy` (`ux_creator_request`), so a double tap creates one task |
| `title` | string | 1–200 characters |
| `description` | string \| null | up to 4,000 characters |
| `dueDate` | `YYYY-MM-DD` \| null | a Cairo calendar day |
| `program` | `{ id, name, publisher }` \| null | a snapshot of the software product when saved (§4) |
| `status` | §2.2 | derived until closed |
| `creatorScope` | `section` \| `department` \| `branch` \| `organization` | the creator's assign scope at creation (§5.2) |
| `assignees[]` | see below | 1–20, one per user |
| `images[]` | see below | the post's and the comments' images |
| `createdByName` | `{ ar, en }` | the creator's name when they created it |
| `confirmedBy`, `confirmedByName`, `confirmedAt`, `confirmNote` | ObjectId, `{ ar, en }`, Date, string \| null | set by confirm |
| `cancelledBy`, `cancelledByName`, `cancelledAt`, `cancelNote` | ObjectId, `{ ar, en }`, Date, string | set by cancel |
| `commentCount` | number | for the card |
| `lastActivityAt` | Date | the sort within a column |
| base fields | | `createdBy`, `updatedBy`, `isDeleted` (never set: no route deletes a task), timestamps, `__v` |

**One assignee:** `{ userId, name: { ar, en }, code, branchId, departmentId, sectionId, step, note,
stepAt }`.
- **Where it comes from.** It is copied from the assignee's login when they are assigned:
  - `user.profile` for the name;
  - `user.username` for the employee code;
  - `user.organization` for the placement.

  That placement is the one ECMS builds every caller's scope from, so the board's filter and the
  coverage test read one source. The HR directory is not used: its listing has no section, and
  the one read that has it also carries the national ID.
- **No `employeeId`.** The task stores no `employeeId`, so the workforce reset
  (`apps/api/src/workforce-reset/targets.ts`) has nothing to classify here, as for vehicle checks.

**One image:** `{ fileId, commentId (null for the post), fileName, mime, size, uploadedBy,
uploadedAt, clientFileId, removedAt, removedBy }`.
- A removed image keeps its entry with `removedAt` set, so its place reads «أُزيلت الصورة».
- The card's image count is the images not removed.

**Indexes.** Production runs without `autoIndex`, so they are built before the first write
(`collectionReady`, `apps/api/src/modules/it/mobile-lines/ensure-collection.ts`):
- `ux_code`;
- `ux_creator_request` (`createdBy`, `clientRequestId`);
- `ix_assignee_status` (`assignees.userId`, `status`);
- `ix_creator_status` (`createdBy`, `status`);
- `ix_status_activity` (`status`, `lastActivityAt`).

The placement fields get indexes only once the scoped board's query plan shows a need. The board
without a search reads the open tasks, 30 days of confirmed ones, and the cancelled ones only when
asked (§7.1).

### 6.2 `it_employee_task_events`: the thread

The thread uses IT's shared `buildItTimelineModel`, as tickets do, and its rows are append-only.
- **Types:**
  - `created`, `edited`;
  - `assigneeAdded`, `assigneeRemoved`;
  - `stepReported`;
  - `returned`, `confirmed`, `cancelled`;
  - `commented`;
  - `imageRemoved`.
- **Typed columns** (the timeline's `extraFields`):
  - `actorNames: { ar, en }`, since the shared `actorName` is one string;
  - `assigneeUserId`, `fromStep`, `toStep`;
  - `body` (0–2,000), for a comment;
  - `clientRequestId`, with a partial unique index on (`subjectId`, `clientRequestId`).
- **The return, confirm and cancel note** goes in the timeline's own `notes`.
- **A comment's images** live on the task (`images[].commentId`), so the thread read takes them
  from the task it already loaded.

## 7. How it works

### 7.1 API (under `/api/v1/it/employee-tasks`)

**Reads** use `authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign')` and the read rule
(§5.1). A task the caller may not open answers 404, never 403, so its existence is not disclosed.

| Route | Grant | What it does | Refusals |
|---|---|---|---|
| `GET /` | view or assign | The board (`ListItEmployeeTasksQuery`, §7.2). Returns `{ cards, counts, truncated }`. **Cards:** the tasks that are not closed first, then those confirmed in the last 30 Cairo days, then (with `includeCancelled`) the cancelled ones; each group newest activity first, at most 500 in all. **Counts:** per column, from a count under the same rule and filters, so they stay right when the cards are truncated. A `search` reaches every age. | 400 |
| `GET /people` | assign | `ListItEmployeeTaskPeopleQuery` (`search`, `page`, `pageSize` ≤ 20) → people the caller may assign (§5.2): `{ userId, name, code, canOpen }`. People with `canOpen: false` are shown disabled («لا يمكنه فتح المهام»). Empty at `own`, without a query. | 400 |
| `GET /:id` | view or assign | The task, with `abilities` and the marks for inactive logins and for people without the view key | 404 |
| `GET /:id/thread` | view or assign | The thread, oldest first: `page`, `pageSize` ≤ 100 | 404 |
| `GET /:id/images/:fileId` | view or assign | One image, in place. The file must be one of this task's images and not removed. `Cache-Control: private, max-age=31536000, immutable`, since a file id never changes | 404 |
| `POST /` | assign | Create (`CreateItEmployeeTask`). A repeated `clientRequestId` returns the first task (200) | 400; 403 `IT_EMPLOYEE_TASK_OUT_OF_SCOPE`; 409 `IT_EMPLOYEE_TASK_REQUEST_REUSED`; 422 `IT_EMPLOYEE_TASK_SELF_ASSIGN`, `IT_EMPLOYEE_TASK_NOT_ASSIGNABLE` |
| `PATCH /:id` | assign + manager | Edit (`UpdateItEmployeeTask`, with `version`) | 404; 403 `IT_EMPLOYEE_TASK_NOT_MANAGER`, `…_OUT_OF_SCOPE`; 409 `STALE_DOCUMENT`; 422 `IT_EMPLOYEE_TASK_CLOSED`, `…_SELF_ASSIGN`, `…_NOT_ASSIGNABLE` |
| `POST /:id/step` | view + assignee | `{ step, note? }` | 404; 403 `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`; 409 after three stale writes; 422 `…_CLOSED`, `IT_EMPLOYEE_TASK_NOTE_REQUIRED` (postponed without a note) |
| `POST /:id/confirm` | assign + manager | `{ note? }` | 404; 403 `…_NOT_MANAGER`; 422 `IT_EMPLOYEE_TASK_NOT_AWAITING`, `…_CLOSED` |
| `POST /:id/return` | assign + manager | `{ note, assigneeUserIds? }` | as confirm; 400 an id that is not a finished assignee |
| `POST /:id/cancel` | assign + manager | `{ note }` | 404; 403 `…_NOT_MANAGER`; 422 `…_CLOSED` |
| `POST /:id/comments` | view or assign + participant | `{ body, clientRequestId }`. `body` is 0–2,000 characters: a comment of images alone has none, and the web never sends an empty comment without images. A repeated `clientRequestId` from the same author returns the first comment (200) | 404; 403 `IT_EMPLOYEE_TASK_NOT_PARTICIPANT`; 409 `…_REQUEST_REUSED`; 422 `…_CLOSED` |
| `POST /:id/images` | view or assign + §5.2 image rule | Multipart through IT's `signedCopyUpload()` (field `file`, one file, 15 MB outer cap): the image, `clientFileId` (UUID) and `commentId` (absent for the post). A repeated `clientFileId` adds nothing (200). At most 10 images on the post and 6 per comment. | 404; 403 `IT_EMPLOYEE_TASK_NOT_UPLOADER`; 422 `…_CLOSED`, `IT_EMPLOYEE_TASK_UPLOAD_WINDOW` (past 30 minutes), `IT_EMPLOYEE_TASK_TOO_MANY_FILES`, `FILE_TOO_LARGE`, `FILE_TYPE_NOT_ALLOWED` |
| `DELETE /:id/images/:fileId` | view or assign + uploader or manager | Marks the image removed, soft-deletes the file, and appends an `imageRemoved` row | 404; 403 `IT_EMPLOYEE_TASK_NOT_UPLOADER`; 422 `…_CLOSED` |

**Error codes:**
- **New, in the central catalog** (`packages/contracts/src/errors/index.ts`):
  - **403**, the caller lacks that role on this task, or a person is outside the assign key's reach:
    `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`, `…_NOT_MANAGER`, `…_NOT_PARTICIPANT`, `…_NOT_UPLOADER`,
    `…_OUT_OF_SCOPE`;
  - **409**, a `clientRequestId` already used by someone else: `IT_EMPLOYEE_TASK_REQUEST_REUSED`;
  - **422:**
    - `…_CLOSED`: the task is confirmed or cancelled;
    - `…_NOT_AWAITING`: a confirm or return before every assignee finished;
    - `…_SELF_ASSIGN`: the caller named themselves;
    - `…_NOT_ASSIGNABLE`: the person is not an active employee login, or does not hold the view key;
    - `…_NOTE_REQUIRED`: postponed without a note;
    - `…_UPLOAD_WINDOW`: an image past the 30 minutes;
    - `…_TOO_MANY_FILES`: past the post's 10 or a comment's 6.
- **Existing:** 400 validation; 409 `STALE_DOCUMENT`; 422 `FILE_TOO_LARGE` and
  `FILE_TYPE_NOT_ALLOWED`, from the file category.

**The software list opens on the assign key too.** `GET /it/software-products` and `GET
/it/software-products/:id` open today on `itSoftware.view` or `itLicense.view`. Both gain
`itEmployeeTask.assign`, and so does `SoftwareProductPicker`'s own check, so an assigner picks a
program without a software grant. A product row carries its id, name, publisher, `active` flag,
record version and timestamps.

### 7.2 Contracts (`packages/contracts/src/modules/it-employee-tasks.ts`)

The contracts get a file of their own, as the fingerprint network's do (`it-fingerprint-fleet.ts`),
exported from `packages/contracts/src/index.ts`. The shapes below are what the API and the web
agree on; every object schema is `.strict()`.

```ts
IT_EMPLOYEE_TASK_STATUSES = ['new','received','inProgress','postponed','awaitingConfirmation','confirmed','cancelled']
IT_EMPLOYEE_TASK_STEPS    = ['pending','received','working','postponed','finished']
IT_EMPLOYEE_TASK_VIEWS    = ['assignedToMe','createdByMe','all']
IT_EMPLOYEE_TASK_EVENT_TYPES = ['created','edited','assigneeAdded','assigneeRemoved','stepReported',
                                'returned','confirmed','cancelled','commented','imageRemoved']
// Limits
TITLE_MAX 200 · DESCRIPTION_MAX 4000 · ASSIGNEES_MAX 20 · NOTE_MAX 500 · COMMENT_MAX 2000
POST_IMAGES_MAX 10 · COMMENT_IMAGES_MAX 6 · UPLOAD_WINDOW_MINUTES 30 · DONE_DAYS 30 · BOARD_MAX 500
IMAGE_MIME_TYPES ['image/png','image/jpeg','image/webp'] · IMAGE_MAX_MB 10
IMAGE_FILE_CATEGORY 'it-employee-task-images'
// (each limit is exported as IT_EMPLOYEE_TASK_<NAME>)

deriveItEmployeeTaskStatus(steps: ItEmployeeTaskStep[]): open status          // §2.2

CreateItEmployeeTaskSchema  { clientRequestId: uuid, title, description: string|null,
                              assigneeUserIds: objectId[1..20], programId: objectId|null,
                              dueDate: ymd|null }
UpdateItEmployeeTaskSchema  { version: int, title?, description?: string|null,
                              assigneeUserIds?: objectId[1..20] (the whole new list),
                              programId?: objectId|null, dueDate?: ymd|null }
ReportItEmployeeTaskStepSchema { step: 'received'|'working'|'postponed'|'finished', note?: string }
ConfirmItEmployeeTaskSchema { note?: string }
ReturnItEmployeeTaskSchema  { note: string, assigneeUserIds?: objectId[] }
CancelItEmployeeTaskSchema  { note: string }
CreateItEmployeeTaskCommentSchema { clientRequestId: uuid, body: string(0..2000) }
ItEmployeeTaskImageFieldsSchema   { clientFileId: uuid, commentId?: objectId }
ListItEmployeeTasksQuerySchema    { view?, search?: string(2..100), programId?, assigneeUserId?,
                                    includeCancelled?: boolean }
ListItEmployeeTaskPeopleQuerySchema { search?, page?, pageSize? (≤ 20) }
ListItEmployeeTaskThreadQuerySchema { page?, pageSize? (≤ 100) }

ItEmployeeTaskAbilitiesDto { report: boolean, manage: boolean, comment: boolean,
                             confirm: boolean, addPostImages: boolean }
ItEmployeeTaskCardDto { id, code, title, program: {id,name}|null, dueDate, status,
                        assignees: {userId, name, step}[], createdBy: {userId, name},
                        commentCount, imageCount, lastActivityAt, abilities }
ItEmployeeTaskBoardDto { cards: ItEmployeeTaskCardDto[], counts: Record<status, number>,
                         truncated: boolean }
ItEmployeeTaskDto = card fields + { description, version, creatorScope,
                    assignees: ItEmployeeTaskAssigneeDto[], images: ItEmployeeTaskImageDto[],
                    confirmed: {by, name, at, note}|null, cancelled: {by, name, at, note}|null,
                    createdAt }
ItEmployeeTaskAssigneeDto { userId, name, code, step, note, stepAt, loginActive, canOpen }
ItEmployeeTaskImageDto    { fileId, commentId, fileName, mime, size, uploadedBy, uploadedAt,
                            removed: boolean }
ItEmployeeTaskThreadEntryDto { id, type, at, actor: {userId, name}, assigneeUserId, fromStep,
                               toStep, body, note }
ItEmployeeTaskPersonDto   { userId, name, code, canOpen }
// names are { ar, en }; ids are strings; dates ISO strings
```

`abilities` come on every card and on the task. The web reads them and never works out coverage
itself, because it has no reach data.

### 7.3 Images

- **The category.** `it-employee-task-images` (PNG, JPEG, WebP; at most 10 MB; no expiry, as the
  task has none) is ensured the first time an image asks for it, by `vehicleCheckPhotoCategory()`'s
  rule.
- **The owner and the authorizer.** Every image is a platform file owned by `{ moduleId: 'it',
  entityType: 'employeeTask', entityId: <task id> }`, on the post or in a comment. Its
  `FileEntityAuthorizer` sets `understandsDelete: true` and answers:
  - `read`: the caller may open the task (§5.1);
  - `write`: the caller is a participant and the task is not closed;
  - `delete`: the caller posted that image (`images[].uploadedBy`) or manages the task, and the task
    is not closed.

  The platform's own file endpoints ask the same questions, so a reader cannot remove someone else's
  image there either. A participant who also holds the platform's `file.edit` could rename the
  file's display name through those endpoints. That changes nothing on the task.
- **Uploads.** An image goes through `signedCopyUpload()`, then `fileService.upload`, then one
  conditional `$push` onto `images[]`. The `$push` requires all of these:
  - the task is not closed;
  - the `clientFileId` is not there yet;
  - the post or the comment has fewer than its cap.

  If the `$push` matches nothing, the stored file is withdrawn, as vehicle checks do. A repeat of the
  same `clientFileId` then answers with what is there, and anything else with the rule it broke.
- **Reads.** `GET /:id/images/:fileId` checks the task, then that the file is one of its images, then
  reads it through `fileService.readEntityOwnedBuffer`.
  - The answer can be cached for a year: a file id never changes.
  - The web keeps one object URL per file id, outside the polled queries, as the vehicle-check
    report does, because a plain `<img src>` would carry no token.
- **In the browser,** before upload:
  - a PNG or WebP of up to 3 MB is sent as it is, so a screenshot's text stays sharp;
  - a JPEG is always redrawn, which drops a camera photo's location data;
  - any image over 3 MB is redrawn, its longest side at most 2,560 px, as a JPEG, by the shared
    `downscaleToJpeg` (`apps/web/src/shared/lib/image-downscale.ts`);
  - an image the browser cannot decode is refused with «تعذّرت قراءة الصورة».

### 7.4 Web (`apps/web/src/modules/it/`)

- **The route guard.** Both routes and the sidebar row are guarded on `itEmployeeTask.view`, which
  every employee holds. The guard is one key because `it-routes.spec.ts` counts
  `<RequirePermission permission="…">`.
- **The API layer:** `api/employee-tasks-api.ts`. It is one file of calls, query keys and hooks, as
  the fingerprint pages keep theirs (`api/fingerprint-fleet-api.ts`), and it has its own contract
  spec.
  - The board and the task page read again every 30 seconds while the tab is visible
    (`refetchInterval`, which React Query pauses in the background), and on focus.
  - Their query keys (`['it', 'employeeTasks']`) join `NOTIFICATION_KEYS` in
    `platform/realtime/invalidation-registry.ts`. Every personal notification
    (`notification:new`) therefore marks them stale, and a person told of a task sees it at once.
- **Pure rules** in `lib/employee-tasks.ts`, with a spec:
  - the columns;
  - the next-step button;
  - what a drop means, given the card's `abilities`;
  - the drag, which follows `operations/lib/crew-drag.ts`:
    - the dragged card's id is kept in a ref, never in React state;
    - the whole board accepts the drag;
    - the move is decided at the drop;
    - a drop is never gated on a custom drag type.
- **Pages:**
  - `pages/EmployeeTasksPage.tsx`, the board;
  - `pages/EmployeeTaskPage.tsx`, the post and its thread.
- **Components** (`components/`):
  - `EmployeeTaskCard` and `EmployeeTaskDialog`;
  - `EmployeeTaskThread` and `EmployeeTaskComposer` (text, pick, drop, paste);
  - `EmployeeTaskImages` (thumbnails and the full-size view);
  - `TaskPeoplePicker`, a multi-select written after compliance's `PeoplePicker`. That picker is
    itself a per-module copy of Administrative Affairs' `EmployeePicker`, each over its module's own
    endpoint;
  - `EmployeeTaskStepBadge` and `EmployeeTaskStatusBadge`.

### 7.5 Notifications and events

**Notification templates.** The texts live in `employee-task-templates.ts`, where the formal-Arabic
check reads them; the IT seed ensures them. Each is category `workflow`:

| Key (`ItEmployeeTaskTemplates`) | To | Channels | Subject (ar / en) | Body (ar / en) |
|---|---|---|---|---|
| `it.employeeTask.assigned` | each assignee added, at create or edit | in-app, push | «مهمة جديدة: {{code}}» / New task: {{code}} | «أسند إليك {{by}} المهمة «{{title}}».» / {{by}} assigned you «{{title}}». |
| `it.employeeTask.awaitingConfirmation` | the creator (§9 for a creator who can no longer manage) | in-app, push | «بانتظار تأكيدك: {{code}}» / Awaiting your confirmation: {{code}} | «أنهى جميع المكلَّفين المهمة «{{title}}».» / Everyone finished «{{title}}». |
| `it.employeeTask.returned` | the assignees sent back | in-app, push | «أُعيدت إليك المهمة {{code}}» / {{code}} was returned to you | «أعاد {{by}} المهمة «{{title}}»: {{note}}» / {{by}} returned «{{title}}»: {{note}} |
| `it.employeeTask.commented` | the creator and every assignee, except the comment's author | in-app | «تعليق جديد على {{code}}» / New comment on {{code}} | «{{by}}: {{excerpt}}» / {{by}}: {{excerpt}} |

- **How they are sent.** After the commit, best effort. A failure is logged at `warn` and never
  undoes the task change. Procurement's notices are also never allowed to undo their change
  (`purchase-request-notices.ts`), but they swallow failures without logging; the logging is new
  here.
- **Where they open.** `ENTITY_ROUTES['it/employeeTask']` → `/it/employee-tasks/:id`, in
  `packages/contracts/src/platform/notification-target.ts`.
- **Their names.** The keys follow the platform's `<module>.<entity>.<event>` notification keys
  (`administration.purchaseRequest.awaitingDecision`). Frozen §8.2's `it.ticketAssigned` style is
  older, and none of those templates exists.

**Domain events.** Two events, one name per fact, as tickets do (frozen §8.1):
- `it.employeeTask.created`, with `{ taskId, code, assigneeUserIds }`;
- `it.employeeTask.statusChanged`, with `{ taskId, code, from, to }`. A step that changes no status
  emits nothing.

They are emitted reliably, through the outbox inside the unit of work (`emit(…, { reliable: true,
session })`), so an automation never misses one. The catalog gains the entity `employeeTask`
(«مهمة موظف» / Employee task) in `EVENT_ENTITY_NAMES`; the action words `created` and
`statusChanged` exist. This design adds no automation.

**Live updates.** There is no realtime topic. `it.employeeTask` is listed in
`REALTIME_EXCLUDED_ENTITIES` as "polled", beside the fingerprint pages. How readers see changes is
in §7.4.

## 8. Not built here

- Priorities, labels, checklists inside a task, recurring tasks, time tracking (§1.3 item 1).
- Notices for postponed, confirmed and cancelled tasks (§1.3 item 10).
- Editing or withdrawing a comment's text. An image can be removed (§1.3 item 15).
- Email notifications.
- Tasks for accounts other than employee logins.

## 9. Risks and limits

- **A wide reader can see a mixed task without managing it.** A task visible through one assignee
  (§1.3 item 9) can be read by a manager who cannot manage it. The creator, or a stand-in whose key
  covers every assignee, manages it.
- **A section head's reach is their home section** (`ScopeSelector` carries one section). A supervisor
  of two sections needs department scope.
- **A transferred assignee** stays under their old unit on that task. The old unit's managers keep it,
  and the new unit's do not. Remedy: a manager removes the person and adds them again, which copies
  the placement afresh.
- **The creator loses the key or leaves.** Stand-ins (§5.2) still manage the task, and super-admin
  covers everyone. To make sure someone is told, the "every assignee finished" notice goes, when the
  creator can no longer manage, to:
  - the organization-scope holders of the assign key;
  - when every assignee sits in one branch, that branch's holders
    (`rbacService.listUserIdsWithPermission`).

  Department and section holders are not looked up, because that would mean evaluating each
  holder's reach. They see «بانتظار تأكيدك» on their board («كل المهام» is their default view).
- **An assignee leaves, or loses the page.**
  - A login that is no longer active is marked «الحساب موقوف».
  - An account the HR-only confinement restricts to HR (`apps/api/src/hr-only-access.ts`) loses the
    view key, and is marked «لا يمكنه فتح المهام».

  Neither can be chosen for a new task (§5.2). A manager removes such a person, and the task can then
  be confirmed. Nothing is removed automatically: that would record a decision nobody took.
- **A removed assignee** can no longer open the task. Their earlier notification opens «هذه المهمة لم
  تعد متاحة لك».
- **Notices are best effort.** A notice lost to a crash after the commit costs at most the 30-second
  wait. The events are not lost (§7.5).
- **Load.**
  - **Readers:** assume, as an order of magnitude, a few hundred people with the page open at
    once. At one board read per 30 seconds each, plus one task-page read for those on a task, that
    is about ten to twenty indexed reads a second.
  - **Payload:** an employee's board is a handful of cards. A manager's is up to 500 slim cards (no
    descriptions; assignees as id, name and step) and 7 counts.
  - **When it stops:** polling stops while the tab is hidden. Images are fetched once per file id
    and then served from the browser.
- **Storage.** Screenshots are kept as long as their task. A heavy year might bring 5,000 tasks,
  with 5 images each at about 300 KB after the browser's redraw: some 7.5 GB a year in object
  storage. The cap per post (10) and per comment (6), and the 30-minute window, bound what one person
  can add to one post or comment. They do not bound the number of comments.
- **Search** is a scan over title and code, within the reader's scope. It needs at least 2
  characters and the web waits for typing to pause, and no index serves it. At this size that is
  acceptable; a text index is the remedy if it is not.
- **Security.**
  - `GET /people` returns the name, the employee code and `canOpen` of active employee logins inside
    the caller's assign scope. It returns no phone numbers or national IDs.
  - Images are private files, readable only by the task's readers.
  - Removal is limited to the person who posted the image or a manager, on every path (§7.3).
  - A thread has no internal notes: every reader of the task reads every comment.

## 10. Amendments to the frozen IT design

This PR edits `it-module-design.md` in place, as earlier sub-features did (the vehicle checks added
§2.12). The frozen design is a design document, not an ADR, and its header allows amendments
through a Design Review such as this one.
- §0, scope: adds employee tasks (FR-23).
- §1, the platform study:
  - Employee Self-Service and its widening by IT;
  - the Files row: IT's upload route for task images, beside the vehicle checks'.
- §2.1, numbering: `employeeTask:global`, `TSK-00001`.
- §2, a new §2.13 «مهمات الموظفين»: the two collections (§6), the read rule, and its anchor on the
  assignees' placement rather than on a branch.
- §3, relationships: the two collections, linked to users, software products and files.
- §4, workflows: a new §4.x for the task's lifecycle (§2.2, §5.3).
- §5: FR-23.
- §6, the states catalog: the task statuses and the assignee steps.
- §7, screen permissions:
  - the rows for `/it/employee-tasks` and `/it/employee-tasks/:id`;
  - the `/it` home row, which every employee now reaches with this one chip;
  - the data-scope paragraph, for the assignee-anchored scope.
- §8.1: `it.employeeTask.created` and `it.employeeTask.statusChanged`.
- §8.2: the four templates, their naming, and that IT's task notices are sent directly after the
  commit.
- §9.1: tasks store the names, codes and placements of people, copied from their logins.
- §10, audit: the task's `create` and `update` actions.
- §12, APIs:
  - the `/it/employee-tasks` row;
  - `GET /it/software-products` and `/:id` also open on `itEmployeeTask.assign`.
- §17: a review-trail entry.

## 11. Delivery plan (one branch, one PR)

**Gate after every step:** `npm run typecheck`, `npm run lint` and `npm run test` (every workspace)
pass. Before the PR, also every check `.github/workflows/ci.yml` runs: `npm run build`,
`gen-permission-matrix.mjs --check`, `check-page-registry.mjs`, `automation-templates.mjs`,
`check-formal-arabic.mjs`, `check-flag-expiry.mjs` and `check-secrets.mjs`. Each step leaves the code green, which is why the navigation row
and the notification route arrive with the web (step 3).

### Step 1 — contracts

| File | Change |
|---|---|
| `packages/contracts/src/modules/it-employee-tasks.ts` | **Create:** §7.2 (vocabularies, limits, `deriveItEmployeeTaskStatus`, schemas, DTOs, `ItEmployeeTaskTemplates`, `ItEmployeeTaskEvents`) |
| `packages/contracts/src/modules/it-employee-tasks.spec.ts` | **Create:** the derived-status rule's six cases and their precedence (finished + postponed → `postponed`; finished + pending → `inProgress`; all finished → `awaitingConfirmation`; received + pending → `received`; all pending → `new`; working + postponed → `inProgress`); every schema's limits; `ReportItEmployeeTaskStep` refuses `pending` |
| `packages/contracts/src/index.ts` | **Modify:** export the new file |
| `packages/contracts/src/errors/index.ts` | **Modify:** the 13 new `IT_EMPLOYEE_TASK_*` codes (§7.1) |

### Step 2 — API (`apps/api/src/modules/it/employee-tasks/`)

| File | Change |
|---|---|
| `employee-task.model.ts` | **Create:** `it_employee_tasks` (§6.1) and the thread model through `buildItTimelineModel` (§6.2) |
| `employee-task.repository.ts` | **Create:** the read rule's `$or` (§5.1), the board read and counts, the conditional image `$push` and comment update; `collectionReady` |
| `employee-task-rules.ts` + `.spec.ts` | **Create:** §5.3 as pure functions; the spec covers every move, every refusal, and the return's assignee list |
| `employee-task-coverage.ts` + `.spec.ts` | **Create:** `assignCovers`, `managesTask` (§5.2). The spec covers every scope; null branch, department and section on either side; the stand-in rule (section under department refused, department over section allowed); never an assignee |
| `employee-task-people.ts` | **Create:** the picker and the assignee check over `userService.list` (`kind`, `status`, `excludedIds`, `holderIds`); empty at `own`; `canOpen` through `rbacService.getEffectivePermissions` |
| `employee-task-images.ts` | **Create:** the file category, the authorizer (`understandsDelete: true`), upload, read, removal |
| `employee-task-templates.ts` | **Create:** the four templates (§7.5) |
| `employee-task-notices.ts` | **Create:** the senders, after the commit, logging failures |
| `employee-task.seed.ts` + `employee-task-seed.spec.ts` | **Create:** ensure the four templates; `addSystemRoleGrants('employee-self-service', ['itEmployeeTask.view'])`. The spec pins that every key a sender uses is a template the seed ensures, and that the widening is called |
| `employee-task.service.ts`, `employee-task.mappers.ts` | **Create:** the actions, abilities, reliable events, the stale retry |
| `employee-task.controller.ts`, `employee-task.routes.ts`, `index.ts` | **Create:** §7.1 |
| `apps/api/src/modules/it/it.module.ts` | **Modify:** `declarePermissions('it', 'itEmployeeTask', …, ['view'], [assign])` on the page `it.employee-tasks` (`sortOrder` 120, after the fingerprint page's 110); the route prefix; the two collections; `seed`; the authorizer |
| `apps/api/src/modules/it/software/product.routes.ts` | **Modify:** `GET /` and `GET /:id` gain `itEmployeeTask.assign` |
| `apps/api/src/platform/realtime/realtime-registry.ts` | **Modify:** `it.employeeTask` in `REALTIME_EXCLUDED_ENTITIES` ("polled") |
| `packages/contracts/src/events/catalog.ts` | **Modify:** the two events and their v1 payloads; `employeeTask` in `EVENT_ENTITY_NAMES` |
| `apps/api/src/platform/kernel/page-registry.spec.ts` | **Modify:** pages 94 → 95; permissions 343 → 345; assigned 316 → 318; unassigned stays 27; `it` 13 → 14 |
| `apps/web/src/modules/it/it-api-contract.spec.ts` | **Modify:** the software list's pinned gate gains the assign key |
| `docs/06-security/permission-matrix.generated.md` | **Regenerate** with `node scripts/gen-permission-matrix.mjs` (CI runs it with `--check`) |

**The integration spec** (`apps/api/tests/integration/it-employee-tasks.spec.ts`, **Create**) uses the
`it-mobile-lines.spec.ts` harness. Each case states its expected answer:
- **Scope:**
  - a section head creates for their section (201) and is refused for another section (403
    `OUT_OF_SCOPE`);
  - a department manager sees and manages that task as a stand-in;
  - the section head cannot manage a task their department manager created (403 `NOT_MANAGER`);
  - a branch holder covers the branch;
  - an employee sees only their own tasks;
  - a task outside every rule answers 404 on every route;
  - a removed assignee gets 404.
- **People:** `GET /people` leaves out the caller, inactive logins, external accounts and other
  scopes; it answers empty at `own`.
- **Assigning:** `SELF_ASSIGN`; `NOT_ASSIGNABLE` for an inactive login and for one without the view
  key; 21 assignees refused (400).
- **Steps:**
  - every step and its derived status;
  - `postponed` without a note (422 `NOTE_REQUIRED`);
  - two assignees reporting at once both succeed.
- **Manager actions:**
  - confirm before everyone finished (422 `NOT_AWAITING`);
  - return named assignees;
  - cancel;
  - every action on a closed task (422 `CLOSED`);
  - a stale edit (409).
- **Comments:**
  - a participant comments;
  - a reader through a wide view key cannot (403 `NOT_PARTICIPANT`);
  - a repeated `clientRequestId` returns the first comment;
  - another user's `clientRequestId` gets 409;
  - a comment racing a confirm is refused (422).
- **Images:**
  - post and comment images within the window;
  - past the window (422 `UPLOAD_WINDOW`);
  - an 11th post image (422 `TOO_MANY_FILES`);
  - a wrong type and an oversized file;
  - a repeated `clientFileId`;
  - an image of another task (404);
  - removal by the poster and by a manager, and refusal for anyone else;
  - the same rules through the platform's `/files` routes (the authorizer's read, write and
    delete).
- **The board:** the 30-day window; search reaching older tasks; cancelled only when asked;
  `truncated` and correct counts past 500.
- **The software list:** it opens on the assign key alone.
- **Self-service:** after the seed, the self-service role holds `itEmployeeTask.view`.
- **Notices and events:**
  - the four notices reach exactly their recipients;
  - an awaiting notice goes to organization-scope holders when the creator lost the key;
  - `created` and `statusChanged` reach the outbox.

### Step 3 — web

| File | Change |
|---|---|
| `apps/web/src/modules/it/api/employee-tasks-api.ts` + `employee-tasks-contract.spec.ts` | **Create:** calls, keys, hooks (§7.4). The spec checks every path the client calls exists on the API router with the gate §7.1 names, after `it-api-contract.spec.ts` |
| `apps/web/src/modules/it/lib/employee-tasks.ts` + `.spec.ts` | **Create:** §7.4's pure rules; the spec covers every column drop, for an assignee, a manager and a reader; the next-step button; the image rule (PNG kept, JPEG redrawn, over 3 MB redrawn) |
| `apps/web/src/modules/it/pages/EmployeeTasksPage.tsx`, `EmployeeTaskPage.tsx` | **Create** |
| `apps/web/src/modules/it/components/EmployeeTask*.tsx`, `TaskPeoplePicker.tsx` | **Create** (§7.4) |
| `apps/web/src/modules/it/pages/employee-tasks-screen.spec.tsx` | **Create:** the board and the task page in both locales: columns, a card's step button, the comment box hidden for a reader, «المهمة مغلقة» on a closed task, an empty state |
| `apps/web/src/modules/it/routes.tsx` | **Modify:** the two routes, guarded on `itEmployeeTask.view` |
| `apps/web/src/modules/it/components/SoftwareProductPicker.tsx` | **Modify:** `allowed` also on `itEmployeeTask.assign` |
| `apps/web/src/modules/it/pages/ItHomePage.tsx` + `it-home-screen.spec.tsx` | **Modify:** the chip, and the "has anything" check gains the view key |
| `apps/web/src/platform/realtime/invalidation-registry.ts` | **Modify:** `['it', 'employeeTasks']` joins `NOTIFICATION_KEYS` |
| `apps/web/src/platform/localization/i18n.ts` | **Modify:** `it.employeeTasks.*` (§2.3), English and Arabic |
| `packages/contracts/src/platform/notification-target.ts` + its spec | **Modify:** `ENTITY_ROUTES['it/employeeTask']` |
| `apps/api/src/seed-navigation.ts` | **Modify:** the IT row after «شبكة أجهزة البصمة», on `itEmployeeTask.view`, icon `clipboard` |
| `apps/api/src/seed-navigation.spec.ts` | **Modify:** 164 → 165 rows |
| `apps/api/tests/integration/auth-seed-login.spec.ts` | **Modify:** `SEEDED_APPLICATIONS` 164 → 165; IT 19 → 20 in the breakdown; the row's route listed |
| `apps/web/src/modules/it/it-routes.spec.ts` | **Modify:** the two paths and their guard |
| `apps/web/src/modules/it/pages/it-board-scroll.spec.ts` | **Modify:** the board page in `BOARDS` |
| `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` | **Modify:** the board remembers `view`, `program`, `assignee`, `cancelled`, `q`; the task page has none |
| `apps/web/src/modules/it/it-i18n.spec.ts` | **Modify:** the step, status and view vocabularies |

### Step 4 — documents

- `docs/12-planning/it-module-design.md`: the amendments of §10.
- `CHANGELOG.md`: an entry under `[Unreleased]`.
- This document: §12 gains a line for anything the build changed.

### Step 5 — checks and handover

- **The full gate** (above).
- **A browser check** in Arabic and English, light and dark, at desktop width and at 390 px, of
  these flows:
  - create a task with two pasted screenshots;
  - each step by drag and by button;
  - confirm and return;
  - a comment with images;
  - removing an image;
  - the 30-second refresh between two signed-in users;
  - the stacked columns on a phone.
- **A fresh-context review of the built code** (the adversarial review), its findings verified and
  fixed, and its outcome recorded in the PR.
- **The PR,** shown to the owner before merging.

## 12. Review

**2026-12-07, preset Full** (the design-review skill). All reviewers ran as their own subagent
types; none was run by fallback.

**Round 1, on the first draft (376 lines):**
- **Stages run:** A (zoom-out), B (comprehension), C (design, structural, style).
- **Main findings fixed:**
  - managers could not see the tasks they were meant to manage (the read used one key's scope);
  - section scope could not be tested by `keyCoversUnit`;
  - the directory has no section;
  - FR-22 was already taken;
  - no alternatives were weighed;
  - the labels were in Arabic only;
  - one person could be both assignee and manager;
  - the derived status contradicted itself;
  - the 500 cap was stated two ways;
  - the program picker was reinvented;
  - scope had crept past the request (priorities, a "blocked" status, the return counter, two
    filters, all dropped);
  - the risks had no remedies.
- **Contested:** lifting compliance's `PeoplePicker` (zoom-out 10). That picker is itself a
  per-module copy over its module's endpoint, and lifting it would change compliance.

**The owner's second message** arrived during round 1 and was folded in: a post, comments,
screenshots, steps.

**Round 2, on the revised draft (749 lines):**
- **Stages run:** B and C again, then D (zoom-out, with round 1's findings) and E
  (implementation readiness, codebase details, style on the delivery plan).
- **Fixed:**
  - images have one upload path, one image per request; the multi-file comment intake is dropped;
  - the file authorizer allowed any reader to delete through the platform's file routes, so delete
    is now its own intent (uploader or manager);
  - accounts confined to HR could be assigned tasks they cannot open;
  - a narrower key could take over a wider key's task, so stand-ins need `creatorScope` or wider;
  - null placements now fail closed;
  - the stored `employeeId` pulled the collection into the workforce reset, so it is dropped;
  - the software picker's route was misnamed, and its detail read and its own check also needed
    the key;
  - `GET /people` at `own` would have listed the accounts the caller created;
  - a comment could land on a task that had just closed;
  - a double tap could create two tasks;
  - people with the same name could not be told apart, so the employee code is now shown;
  - notifications were trimmed to four;
  - the realtime topic was dropped for polling, plus a refresh on every notification;
  - the events were cut to two, sent through the outbox;
  - the image count had no source, and camera photos kept their location;
  - the board's counts would have been wrong when truncated;
  - wide view readers could comment and notify everyone, so comments are for participants;
  - the delivery plan had no files, counts, gates or cases, and its steps broke specs in between;
  - wording: answer 4 restated wrongly, author choices credited to the owner, labels without English.
- **Contested:**
  - "a per-user room exists, so polling is unjustified" (design 1): the notification push to a
    user's room is used (§7.4). A per-user room for task signals would still be new.
  - "comments never collide" was right to flag, and the claim is gone.
- **Accepted, recorded without change:**
  - a participant holding `file.edit` can rename an image's display name through the platform's
    file routes (§7.3);
  - the search is unindexed (§9).
- **Open:** none. The defaults in §1.3 go to the owner with this design.

A fresh-context review of the built code follows the build (§11, step 5).
