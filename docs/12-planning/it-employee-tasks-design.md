# IT — Employee tasks («مهمات الموظفين», FR-23)

**Status:** DRAFT, revised after the first fresh-context review (§12). The owner asked for the page
on 2026-12-07, answered the four questions put to him the same day (§1.1), and the same day added
two requests: a task reads like a post with comments and screenshots, and each person moves the
task through steps. The remaining choices are the author's defaults (§1.3), each named to him so he
can overturn it.

This document is the Design Review that the frozen IT design ([it-module-design.md](it-module-design.md),
header) requires for "any deviation or discovery that needs an architectural change". Here those
are:
- the first repository to use `hasAssignees` for `own` scope;
- Employee Self-Service widened with an IT key;
- IT's first notifications;
- an IT upload route for a new kind of file;
- a realtime topic keyed on a write grant.

Its amendments to that design are listed in §10.

## 1. The request, the decisions and the defaults

### 1.1 What the owner asked and decided

**The problem.** Managers in every department hand work to their people, and today ECMS keeps no
record of it. Nobody can see who was asked, where each person is with it, or whether a manager
accepted the result. The owner wants that record inside ECMS. The person doing the work reports
where they are; the manager, not the worker, says when it is really finished.

**The request** (2026-12-07): «عايز ازود Page جديدة فى الـ IT فيها المدير او رئيس القسم او مشرف كل
إدارة .. يقدر يدى Tasks للأشخاص التابعين ليه .. حاجة زى Trello كدا .. والشخص يدى موقفه خلصها ولا لأ
.. بس فى النهاية لازم المدير او المسئول يقول فعلاً هى خلصت ولا لأ .. وطبعاً بختار الموظف اللى بيقوم
بالدور دا او اكتر من واحد — اسمها مثلاً Employee Tasks أو مهمات الموظفين — وأقدر كمان أحدد هو شغال
على أى برنامج من البرامج المسجله على ECMS».

In English: a new IT page where the manager, the section head or each department's supervisor
gives tasks to the people under them, on a Trello-like board. The person says whether they
finished, but in the end the manager or the person responsible says whether it is really finished.
One task can go to one person or several. The page is called «Employee Tasks» or «مهمات
الموظفين», and a task can name the program the person is working on, from the programs registered
in ECMS.

**His four answers** (2026-12-07). Each question offered a recommended answer and alternatives,
and he chose the recommended answer every time:
1. **Who may give tasks to whom.** He chose «بالصلاحية والنطاق» (by grant and data scope), over
   "by the employee's direct-manager field" and "anyone to anyone". This follows his standing rule
   for authorization: «الأفضل ما نعتمدش على خانة Manager الموجودة في Employee كمرجع أساسي
   للـauthorization. المرجع الأساسي يكون Department + Branch + Role/Scope + Delegated Permissions»
   ([approvals.ts](../../packages/contracts/src/platform/approvals.ts)). In English: do not use
   the employee's Manager field as the basis of authorization; use department, branch, role and
   scope, and delegated permissions.
2. **What "the programs registered on ECMS" are.** He chose «سجل البرمجيات في IT» (the IT software
   register, «البرمجيات» at `/it/software`, collection `it_software_products`), over "ECMS's own
   modules" and "free text".
3. **One task or one per person.** He chose «مهمة واحدة وكل واحد موقفه»: one task with several
   assignees, each with their own position, which the manager confirms once or returns. The
   alternative was a copy of the task per person.
4. **Who sees their tasks.** He chose «كل موظف عنده حساب»: every employee with an ECMS login sees
   the tasks given to them. The alternative was "only people given a role".

### 1.2 His second message: a post, comments, screenshots, steps

The same day: «وعايز الـ Task تبقى شبه Post كدا وتحتها Comments ويقدر يرفع Screen shots وهكذا —
وكل Task يبقى فيها خطوات مثلاً استلمت التاسك .. شغال عليها .. مؤجله .. منتهيه .. وهكذا».

In English: a task should read like a post, with comments under it, and people can upload
screenshots. Each task has steps, for example "I received the task", "I'm working on it",
"postponed" and "finished".

What this means here:
- **The task opens as a post** (§3.4). It shows who posted it, the text and its screenshots; the
  comments follow underneath, each of which may carry screenshots too. Every step change appears
  in the same thread.
- **Each assignee moves through steps** (§2.2): not received yet, received, working on it,
  postponed (with a reason), finished. The manager then confirms the task or returns it.

### 1.3 Defaults (the author's, named to the owner)

Each default is the author's choice, not the owner's. Each gives its alternative and what it
costs, so he can overturn it.

1. **What a task holds.**
   - **Kept:** a title, a description, one to twenty assignees, an optional program, an optional
     due date, and a code (`TSK-00001`) so people can refer to it on the phone.
   - **Left out:** priorities, labels and checklists inside a task. None was asked for, and each
     adds a field, a filter and a vocabulary. A follow-up adds them if he wants them.
2. **The steps** are the five in §2.2, in the owner's words. The alternative was a free status
   text per person, which no board column could sort on.
3. **Postponing needs a reason.** «مؤجلة» without a reason tells the manager nothing. Finishing
   takes an optional note.
4. **Who confirms («المدير او المسئول»).** The creator, or anyone whose assign grant covers every
   assignee of the task (§5.2), such as a department manager standing in for a section head who is
   away. The alternative, the creator alone, leaves the task stuck when the creator is away or
   leaves.
5. **Nobody confirms their own work.** The creator cannot assign themselves («للأشخاص التابعين
   ليه»: to the people under them). A person who is an assignee on a task never acts as its
   manager. The alternative, letting a manager also be an assignee, would let one person both do
   the work and accept it.
6. **Confirming needs every assignee at «منتهية»** (finished). A manager who wants to close a task
   with an absent assignee first removes that assignee. The alternative, confirming over unfinished
   parts, would mark work done that nobody reported.
7. **Returning** («لم تنتهِ — إعادة») needs a note. The manager picks which finished assignees go
   back to «جارٍ العمل عليها» (working on it); by default, all of them.
8. **Confirmed and cancelled are final.** A confirmed task is not reopened; a new task is created
   instead. Reopening would let the record of what a manager accepted change after the fact. No
   route deletes a task, a step or a comment.
9. **Notifications** are in-app, plus phone push where the person allowed it, not email (§7.5).
   The alternative, email, needs addresses that many employee logins do not have.
10. **The picker lists only people who can sign in:** active employee logins inside the assigner's
    scope, never the assigner. An employee with no login is not listed, and the picker says so
    («يظهر هنا من لديهم حساب على ECMS فقط»). He chose that every employee has a login (answer 4).
11. **The page lives in the IT section of the sidebar**, as he asked («فى الـ IT»). Every employee
    login therefore gets an IT section holding this one page; the IT home shows such a reader only
    its chip. The alternative was a self-service entry, outside IT.

    Because the self-service role is widened again on every start, an administrator cannot take
    the page away from employees by editing that role; turning it off is a code change.
12. **Closed tasks are read-only.** Nobody can comment on or add screenshots to a confirmed or
    cancelled task. The thread stays as it was when the task closed.

## 2. Words

### 2.1 Roles on a task

| Word | Meaning |
|---|---|
| creator | the person who created the task; holds `itEmployeeTask.assign` |
| assignee («المكلَّف») | a person the task is given to; 1–20 per task |
| manager («المسؤول عن المهمة») | a role on one task, not a job title: the creator while they hold the assign key, or anyone whose assign key covers every assignee (§5.2); never an assignee of that task |
| reader | anyone who may open the task (§5.1) |

Job titles keep their own words: section head «رئيس القسم», department manager «مدير الإدارة»,
branch manager «مدير الفرع». The owner's «مشرف كل إدارة» (each department's supervisor) is read
as a department manager, holding the key at department scope; «المدير» as a department or branch
manager. That mapping is the author's.

### 2.2 Steps and task statuses, with their labels

**An assignee's step** (`assignees[].step`):

| Value | Shown about anyone | The assignee's own button | Notes |
|---|---|---|---|
| `pending` | «لم تُستلم بعد» — Not received yet | — | the first step; nobody returns to it |
| `received` | «تم الاستلام» — Received | «استلمت المهمة» — I received it | |
| `working` | «جارٍ العمل عليها» — Working on it | «أعمل عليها» — I'm working on it | |
| `postponed` | «مؤجلة» — Postponed | «تأجيل» — Postpone | needs a reason (`note`, 1–500) |
| `finished` | «منتهية» — Finished | «أنهيتها» — I finished it | optional note (≤ 500) |

The button speaks in the first person, because only the assignee presses it. The label shown to
everyone else describes the work, so a manager never reads «أنهيتها» (I finished it) beside
someone else's name.

**A task's status** (`status`), which is also its board column:

| Value | Column label | When |
|---|---|---|
| `new` | «جديدة» — New | nobody has received it |
| `received` | «تم الاستلام» — Received | at least one received, nobody working, postponed or finished |
| `inProgress` | «قيد التنفيذ» — In progress | anyone working, or some finished and none postponed |
| `postponed` | «مؤجلة» — Postponed | anyone postponed and nobody working |
| `awaitingConfirmation` | «بانتظار التأكيد» — Awaiting confirmation | every assignee finished |
| `confirmed` | «مكتملة» — Done | a manager confirmed it |
| `cancelled` | «ملغاة» — Cancelled | a manager cancelled it; not a column (§3.2) |

**The derived-status rule** (`deriveItEmployeeTaskStatus` in the contracts; the only copy, used by
the API and the web) applies to a task that is neither confirmed nor cancelled. It takes the first
case that holds:
1. every assignee `finished` → `awaitingConfirmation`;
2. any `working` → `inProgress`;
3. any `postponed` → `postponed`;
4. any `finished` → `inProgress`;
5. any `received` → `received`;
6. otherwise → `new`.

So a task where one person finished and another postponed shows as postponed: it is stalled on
someone.

### 2.3 Other labels

| Key | Arabic | English |
|---|---|---|
| page | «مهمات الموظفين» | Employee tasks |
| the assign key | «إسناد المهام إلى الموظفين» | Assign tasks to employees |
| the view key | «عرض مهمات الموظفين» | View employee tasks |
| view `assignedToMe` | «المسندة إليّ» | Assigned to me |
| view `createdByMe` | «التي أسندتها» | Created by me |
| view `all` | «كل المهام» | All tasks |
| new task | «مهمة جديدة» | New task |
| confirm | «تأكيد الإنجاز» | Confirm done |
| return | «لم تنتهِ — إعادة» | Not done — return |
| cancel | «إلغاء المهمة» | Cancel task |
| awaiting the reader | «بانتظار تأكيدك» | Awaiting your confirmation |
| stale | «تغيّرت المهمة — أُعيد تحميلها» | The task changed — reloaded |
| inactive assignee | «الحساب موقوف» | Account suspended |

The word for "tasks" is «مهمات» in the page's name, as the owner wrote it, and «المهام» inside
sentences and labels; both are correct Arabic plurals. Every string goes through the IT i18n file
in both locales, in formal Arabic.

## 3. What the user sees

`/it/employee-tasks`, «مهمات الموظفين», in the IT section of the sidebar, with the `checklist`
icon. A task opens at `/it/employee-tasks/:id`, as a ticket opens at `/it/tickets/:id`.

### 3.1 The header

The header carries the title, the IT breadcrumb and «مهمة جديدة» (for holders of the assign key
only). Under it:
- **Three views.** A view only narrows what the server already allows; it is never a permission
  boundary.
  - «المسندة إليّ» (`assignedToMe`), the default for everyone: the tasks the reader is an assignee
    of.
  - «التي أسندتها» (`createdByMe`), shown to holders of the assign key: the tasks the reader
    created.
  - «كل المهام» (`all`), shown to holders of the assign key or of the view key at a scope wider
    than `own`: every task the reader may open (§5.1).
- **Filters:** search in the title or the code; program; assignee (in «التي أسندتها» and «كل
  المهام»); «عرض الملغاة» (show cancelled). They stay in the URL and are remembered, as on IT's
  other lists.

### 3.2 The board

The board has six columns (§2.2), each with its count. It scrolls sideways on a narrow screen; on
a phone the columns stack.
- «مكتملة» holds the tasks confirmed in the last 30 Cairo days.
- A search reaches every task, of any age.
- With «عرض الملغاة», cancelled tasks appear as a seventh column at the end.

**Each card shows:**
- the code and the title;
- the program as a chip, when there is one;
- the due date, in red once the Cairo day has passed and the task is not confirmed;
- each assignee's initials, with a dot in their step's colour;
- a «مؤجلة» flag when any assignee postponed;
- the number of comments and screenshots;
- «بانتظار تأكيدك» when the reader may confirm it;
- for an assignee, their next step as a small button («استلمت المهمة», then «أعمل عليها» …).
  On a task with several assignees, the card may already sit in that column.

### 3.3 Drag and drop

Cards can be dragged, as in Trello. Every move is also a button, for the keyboard and for phones.
Since nobody is both an assignee and a manager of one task (§1.3 item 5), a drop has one meaning:
- **an assignee** dropping the card on a column sets their own step:
  - «تم الاستلام» → `received`;
  - «قيد التنفيذ» → `working`;
  - «مؤجلة» → `postponed`, and asks for the reason;
  - «بانتظار التأكيد» → `finished`, and offers the note;
- **a manager** dropping a card from «بانتظار التأكيد»:
  - on «مكتملة» confirms it;
  - on «قيد التنفيذ» returns it, and asks for the note and for who goes back;
- **anything else** is refused, with a message saying why («لا يمكن نقل مهمة لست مكلَّفًا بها»).

When one assignee of several finishes, the card may stay where it is. The toast says so, and the
card's initials show who is left.

### 3.4 The task page: a post and its thread

`/it/employee-tasks/:id` reads top to bottom:
1. **The post:**
   - the creator's name and the time it was posted;
   - the code and the title, the description, the program and the due date;
   - its screenshots, as a grid of thumbnails, each opening full size.
2. **The people:** each assignee with their step, the time of it and its note. A suspended login
   is marked «الحساب موقوف», so a manager knows to remove that person before confirming.
3. **The reader's actions:**
   - an assignee: the step buttons;
   - a manager: «تأكيد الإنجاز», «لم تنتهِ — إعادة», «تعديل» and «إلغاء المهمة».
4. **The thread**, oldest first:
   - comments, each with its author, time, text and screenshots;
   - and between them, one-line entries for every step, edit, return, confirmation and
     cancellation («أحمد علي: جارٍ العمل عليها · 10:42»).
5. **The comment box** at the bottom:
   - text, plus up to six screenshots;
   - images can be picked, dropped onto the box, or pasted from the clipboard (Ctrl+V), which is
     how most screenshots are taken;
   - on a confirmed or cancelled task the box is replaced by «المهمة مغلقة» (the task is closed).

### 3.5 Creating and editing

The dialog holds:
- the title and the description;
- the assignees: a multi-select people picker, searched on the server;
- the program: IT's existing `SoftwareProductPicker`;
- the due date (a native date input);
- on create, up to ten screenshots for the post, picked, dropped or pasted.

The screenshots upload one by one after the task is saved, each with its own progress. If one
fails, the task still exists, the dialog says which image failed, and the post offers «إضافة صورة»
(add an image) to try again.

Editing changes the text, the program, the due date and the assignees. A manager adds or removes
the post's screenshots from the task page while the task is open. A screenshot in a comment can be
removed by the comment's author or a manager; the comment then shows «أُزيلت الصورة» (image
removed) in its place.

### 3.6 Empty states

- «المسندة إليّ» with nothing: «لا توجد مهام مسندة إليك».
- «التي أسندتها» with nothing: «لم تُسند مهام بعد. اضغط «مهمة جديدة» لإسناد مهمة».
- A link to a task the reader can no longer open (for example, they were removed from it): «هذه
  المهمة لم تعد متاحة لك».

## 4. Choices considered

| Choice | Taken | Set aside, and why |
|---|---|---|
| Where tasks live | a new collection | **The help-desk tickets** (`it_tickets`). A ticket is a request to IT: requester, technician department, SLA, one technician, `itTicket.*` grants. A task goes from a manager to their people in any department, with several assignees, each on their own step, and a manager's confirmation. Bending tickets would change what their grants and SLA mean. |
| The confirmation step | a manager action on the task | **The platform approval engine** (`approvals.ts`). It models a chain of approvers per request type, at unit, department, branch or organization level, with no section level. Here one manager confirms once, and a return goes back to the same people. An approval request per task would add a second record and a second inbox for one click. |
| One task, or one per person | one task, `assignees[]` | One copy per person: the owner's answer 3 chose against it. One consequence is that a task is visible through any one of its assignees (§5.1). |
| Each assignee's unit | copied from their login when assigned | **A live lookup on every read.** The data scope must filter in the task query itself, on `assignees.*`; a live lookup is a join on every board read. The cost is that a transferred assignee stays under their old unit on that task (§9). |
| The program | a snapshot (id, name, publisher) | **A bare reference.** Every reader would then need a software grant to see the name. A later rename in the register does not reach old tasks. |
| Screenshots | an IT upload route, with a file authorizer | **The platform Files upload** that tickets use. It needs `file.create` and `file.view`, which self-service does not hold, and every employee posts screenshots here. Vehicle checks set this precedent (`vehicle-check-files.ts`). |
| Comments | rows of the task's thread, each written with its screenshots in one request | **A separate comments collection**, and attaching images to a comment after it is posted. The tickets' thread is already "both history and conversation" (`timeline.model.ts`). Writing a comment and its images together keeps every row append-only. |
| Telling people | notices sent directly, plus domain events | **Events alone, with a subscription sending the notices.** IT's tickets emit events and send no notices; procurement sends its notices directly after the commit (`purchase-request-notices.ts`). The events here are for automations (§7.5). |
| Live updates for employees | the board reads again every 30 s while visible, and on focus | **A per-user realtime room.** Rooms are per topic and branch, and an `own` grant joins none (`realtime-rooms.ts`). A per-user room would be a platform change. |
| Where the page lives | IT, as the owner said | self-service (§1.3 item 11) |

## 5. Grants and rules

### 5.1 Grants

One resource, `itEmployeeTask`, «مهمات الموظفين», on the page `it.employee-tasks`:

| Key | What it allows |
|---|---|
| `itEmployeeTask.view` | Open the tasks one created or is an assignee of, at any scope. At a wider scope, also every task with at least one assignee in that scope. Report one's own step, and comment, on a task one may open. |
| `itEmployeeTask.assign` | Create tasks for the employees this key's scope covers (§5.2). Manage the tasks one created, and the tasks whose every assignee this key covers. Open every task with at least one assignee in this key's scope. Search the people the dialog offers. |

**Data scope**, as ECMS defines it (`shared/types/index.ts`, `org-scope-match.ts`):
- A grant is held at one of `own`, `section`, `department`, `branch` or `organization`.
- The scope is relative to the holder. `section` is the holder's own section (one section only);
  `department` is the departments their grants reach; `branch` is their branches;
  `organization` is everything, narrowed to the branch picked in the command bar.
- Sections sit inside departments, and departments inside branches.
- `own` is the records one created or is attached to.

**The read rule.** A reader may open a task when any of these holds:
- they created it, or are one of its current assignees;
- one assignee is inside their view key's scope;
- one assignee is inside their assign key's scope.

The repository applies it as one `$or`: `own`, plus `scopeFilter` for each key above `own`. The
base repository's filter is either `own` or hierarchical, never both (`base.repository.ts`
`scopeFilter`), so the union is spelled out here. Without it, a department manager holding the
assign key would not see a section head's task, and a creator whose key is wider than `own` would
lose sight of their own tasks.

**Self-service.**
- Employee Self-Service is widened with `itEmployeeTask.view` on every start, by
  `rbacService.addSystemRoleGrants('employee-self-service', …)`. HR's loans do the same
  (`hr/employee-loans/ess-grants.ts`, called from `hr.seed.ts`).
- Self-service is held at `own` scope, so every employee login sees exactly the tasks they created
  or are assigned. Every employee login is given that role when it is created
  (`self-activation.service.ts`, `employee.service.ts`), without an administrator assigning it.
- The IT manifest gains a `seed` for this, and for the notification templates (§7.5).

**The assign key.** No role is seeded with it. Super-admin holds every key through the registry
sync; the owner, or an administrator he asks, gives it in a role:
- to section heads at `section`;
- to department managers at `department`;
- to branch managers at `branch`.

At `own` it covers nobody: the picker is empty, and a create is refused.

### 5.2 Who covers whom

**One test**, `assignCovers(ctx, placement)`, decides both "may assign this person" and "manages
this task". It is applied to the assignee's placement (§6.1):
- `section`: the assignee's `sectionId` is the holder's section;
- `department`, `branch`, `organization`: `keyCoversUnit(ctx, 'itEmployeeTask.assign', branchId,
  departmentId)`, the test IT's asset moves use (`keyReachesBranch`, frozen §12). That function
  returns false for `section`, which is why the section case is spelled out;
- `own`: never.

**A reader manages a task** when all of these hold:
- they hold `itEmployeeTask.assign`;
- they created it, or `assignCovers` holds for every assignee;
- they are not one of its assignees.

**Other rules:**
- Reporting a step needs the caller to be an assignee.
- Commenting, and adding a screenshot to a comment, needs the caller to be a reader, on a task that
  is not confirmed or cancelled.
- Adding or removing the post's screenshots needs a manager. Removing a comment's screenshot needs
  its author or a manager. Both need a task that is not confirmed or cancelled.

### 5.3 Step and manager rules (pure, `employee-task-rules.ts`)

**An assignee's step.**
- An assignee may move between `received`, `working`, `postponed` and `finished`, in any order,
  while the task is not confirmed or cancelled. Nobody moves back to `pending`.
- `postponed` needs a `note` of 1–500 characters. `finished` takes an optional `note` of up to 500.
- After every step the task's status is derived again (§2.2).

**A manager's actions:**

| Action | Allowed from | Effect |
|---|---|---|
| confirm (optional note ≤ 500) | `awaitingConfirmation` | → `confirmed`; `confirmedBy`, `confirmedByName` and `confirmedAt` are set |
| return (note 1–500; `assigneeUserIds`, default every finished assignee) | `awaitingConfirmation` | the named assignees → `working`; the status is derived again |
| cancel (note 1–500) | any status but `confirmed` and `cancelled` | → `cancelled`; `cancelledBy`, `cancelledByName`, `cancelledAt` and `cancelNote` are set |
| edit | any status but `confirmed` and `cancelled` | title, description, program, due date, assignees. An added assignee starts at `pending`; a removed one leaves the task and their thread entries stay. The status is derived again. |

**The guards:**
- A task always keeps at least one assignee.
- The same person is never on a task twice.
- The creator is never an assignee.
- Every added assignee must be an active employee login that `assignCovers` holds for at the time
  of the edit. People already on the task stay, even if they have moved since.

### 5.4 Concurrency

- **Every write runs in one `unitOfWork`:** load the task, check the rule, write it with its
  version (`__v`), append the thread entry, audit.
- **An edit** carries the `version` the form was opened on. If someone changed the task since, the
  edit gets `StaleDocumentError` (409). The page reloads the task and says «تغيّرت المهمة — أُعيد
  تحميلها»; the first writer's change stands.
- **Step reports and manager actions** carry no version. They act on the task as it is now, so the
  server re-reads it and tries again on a stale write, up to three times (the retry of
  `fleet/fuel-cards/number-repair/number-repair.service.ts`). Two assignees reporting at the same
  moment both succeed.
- **A comment does not write the task.** It appends a thread row, then bumps `lastActivityAt` and
  the comment count with one unconditional update, so comments never collide with steps.

## 6. The record

### 6.1 `it_employee_tasks`

| Field | Type | Notes |
|---|---|---|
| `code` | string | `TSK-00001`, from `nextSequenceValue('employeeTask:global')` (frozen §2.1); unique (`ux_code`) |
| `title` | string | 1–200 characters |
| `description` | string \| null | up to 4,000 characters |
| `dueDate` | `YYYY-MM-DD` \| null | a Cairo calendar day, not an instant |
| `program` | `{ id, name, publisher }` \| null | a snapshot of the software product when saved (§4) |
| `status` | §2.2 | derived until confirmed or cancelled |
| `assignees[]` | see below | 1–20, one per user |
| `attachments[]` | see below | the post's screenshots, up to 10 |
| `createdByName` | `{ ar, en }` | the creator's name when they created it, for the post |
| `confirmedBy`, `confirmedByName`, `confirmedAt`, `confirmNote` | ObjectId, `{ ar, en }`, Date, string \| null | set by confirm |
| `cancelledBy`, `cancelledByName`, `cancelledAt`, `cancelNote` | ObjectId, `{ ar, en }`, Date, string | set by cancel |
| `commentCount` | number | for the card |
| `lastActivityAt` | Date | the sort within a column |
| base fields | | `createdBy`, `updatedBy`, `isDeleted` (never set here: no route deletes a task), timestamps, `__v` |

**One assignee:**
`{ userId, employeeId, name: { ar, en }, branchId, departmentId, sectionId, step, note, stepAt }`.
- The name and the placement are copied from the assignee's **login** when they are assigned:
  `user.profile` for the name, `user.organization` for the placement. That is the same placement
  ECMS builds every caller's scope from (`rbac.service.ts`), so the board's filter and the
  coverage test (§5.2) read one source.
- The HR directory is not used: its listing has no section, and the one read that has it also
  carries the national ID.

**One attachment** (post or comment): `{ fileId, fileName, mime, size, uploadedBy, uploadedAt,
clientFileId }`.

**Indexes** (built before the first write, as production runs without `autoIndex`; the vehicle
checks' `collectionReady` rule):
- `ux_code`;
- `ix_assignee_status` (`assignees.userId`, `status`);
- `ix_creator_status` (`createdBy`, `status`);
- `ix_status_activity` (`status`, `lastActivityAt`).

The placement fields get indexes only once the scoped board's query plan shows a need. The board
reads at most the tasks that are not closed plus 30 days of confirmed ones.

### 6.2 `it_employee_task_events`: the thread

The thread uses IT's shared `buildItTimelineModel`, as tickets do. Its rows are append-only.

**Types:**
- `created`, `edited`;
- `assigneeAdded`, `assigneeRemoved`;
- `stepReported`;
- `returned`, `confirmed`, `cancelled`;
- `commented`;
- `attachmentAdded` (a post screenshot) and `attachmentRemoved` (a post or comment screenshot
  taken off). A comment's row is never changed: the thread read marks the screenshots that a later
  `attachmentRemoved` row names.

**Typed columns** (the timeline's `extraFields`, so the thread can filter on them):
- `assigneeUserId`, `fromStep` and `toStep`, for a step;
- `body` (up to 2,000 characters) and `attachments[]` (up to 6), for a comment;
- `clientRequestId`, with a partial unique index on (`subjectId`, `clientRequestId`), so a comment
  sent twice is stored once.

Each row also carries the actor's user id and name at the time, and `notes` for a return, confirm
or cancel note.

## 7. How it works

### 7.1 API (under `/api/v1/it/employee-tasks`)

Reads use `authorizeAny('itEmployeeTask.view', 'itEmployeeTask.assign')` and the read rule
(§5.1). A task the caller may not open answers 404, never 403, so its existence is not disclosed.

| Route | Grant | What it does | Refusals |
|---|---|---|---|
| `GET /` | view or assign | The board: `view=assignedToMe\|createdByMe\|all`, `search`, `programId`, `assigneeUserId`, `includeCancelled`. It returns cards (§7.2): every task not confirmed or cancelled, plus those confirmed in the last 30 Cairo days, newest activity first, at most 500 in all. Beyond 500 it sets `truncated: true`, and the page asks for a filter. A `search` reaches every age. | 400 a bad query |
| `GET /people?search=` | assign | Active employee logins the assign key covers, without the caller: id, name, and nothing else. Read through the users service, paginated. | — |
| `GET /:id` | view or assign | The task, with `abilities: { report, manage, comment }` and the inactive-login marks | 404 |
| `GET /:id/thread` | view or assign | The thread, oldest first, paginated | 404 |
| `GET /:id/files/:fileId` | view or assign | One screenshot, shown in place; the file must belong to this task | 404 |
| `POST /` | assign | Create | 400; 403 `IT_EMPLOYEE_TASK_OUT_OF_SCOPE`; 422 `IT_EMPLOYEE_TASK_SELF_ASSIGN`, `IT_EMPLOYEE_TASK_NOT_EMPLOYEE_LOGIN` |
| `PATCH /:id` | assign + manager | Edit, with `version` | 404; 403 `IT_EMPLOYEE_TASK_NOT_MANAGER`, `…_OUT_OF_SCOPE`; 409 stale; 422 `IT_EMPLOYEE_TASK_CLOSED`, `…_SELF_ASSIGN`, `…_NOT_EMPLOYEE_LOGIN` |
| `POST /:id/step` | view + assignee | Report one's own step: `{ step, note? }` (`note` required for `postponed`) | 404; 403 `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`; 422 `…_CLOSED` |
| `POST /:id/confirm` | assign + manager | Confirm: `{ note? }` | 404; 403 `…_NOT_MANAGER`; 422 `IT_EMPLOYEE_TASK_NOT_AWAITING`, `…_CLOSED` |
| `POST /:id/return` | assign + manager | Return: `{ note, assigneeUserIds? }` | as confirm |
| `POST /:id/cancel` | assign + manager | Cancel: `{ note }` | 404; 403 `…_NOT_MANAGER`; 422 `…_CLOSED` |
| `POST /:id/comments` | view or assign + reader | Multipart: `body` (0–2,000 characters; empty only with an image), `clientRequestId`, `files` (0–6 images). A repeated `clientRequestId` returns the first comment (200). | 404; 422 `…_CLOSED`; 422 `FILE_TOO_LARGE`, or a wrong type (the file category) |
| `POST /:id/attachments` | assign + manager | Multipart: one image and its `clientFileId`, for the post; at most 10 per task; a repeated id adds nothing (200) | 404; 403 `…_NOT_MANAGER`; 422 `…_CLOSED`, `IT_EMPLOYEE_TASK_TOO_MANY_FILES` |
| `DELETE /:id/files/:fileId` | view or assign + manager, or the comment's author | Remove a screenshot from the post or from a comment. The file is soft-deleted and an `attachmentRemoved` row is added to the thread; the comment row itself is not changed | 404; 403 `…_NOT_MANAGER`; 422 `…_CLOSED` |

**Error codes:**
- **New, in the central catalog** (`packages/contracts/src/errors`):
  - `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`, `IT_EMPLOYEE_TASK_NOT_MANAGER` and
    `IT_EMPLOYEE_TASK_OUT_OF_SCOPE` (403): the caller lacks that role on this task, or a person is
    outside the assign key's reach;
  - `IT_EMPLOYEE_TASK_CLOSED` (422): the task is confirmed or cancelled;
  - `IT_EMPLOYEE_TASK_NOT_AWAITING` (422): a confirm or return before every assignee finished;
  - `IT_EMPLOYEE_TASK_SELF_ASSIGN` (422): the caller named themselves;
  - `IT_EMPLOYEE_TASK_NOT_EMPLOYEE_LOGIN` (422): the person is not an active employee login;
  - `IT_EMPLOYEE_TASK_TOO_MANY_FILES` (422): the post already holds 10 screenshots.
- **Existing:** 409 `STALE_DOCUMENT`; 400 validation.

**The software picker is reused.** The product list (`GET /it/software/products`) opens today on
`itSoftware.view` or `itLicense.view`. It gains `itEmployeeTask.assign`, so an assigner picks a
program with IT's existing `SoftwareProductPicker` and needs no software grant. A product row
carries a name, a publisher, a version and flags, nothing private.

### 7.2 Contracts (`packages/contracts/src/modules/it.ts`, a new section)

- **Vocabularies:**
  - `IT_EMPLOYEE_TASK_STATUSES` and `IT_EMPLOYEE_TASK_STEPS`;
  - `IT_EMPLOYEE_TASK_VIEWS`;
  - `IT_EMPLOYEE_TASK_EVENT_TYPES`.
- **Limits:**
  - `IT_EMPLOYEE_TASK_TITLE_MAX` (200), `…_DESCRIPTION_MAX` (4,000);
  - `…_ASSIGNEES_MAX` (20);
  - `…_NOTE_MAX` (500), `…_COMMENT_MAX` (2,000);
  - `…_POST_FILES_MAX` (10), `…_COMMENT_FILES_MAX` (6);
  - `…_DONE_DAYS` (30), `…_BOARD_MAX` (500).
- **Files:** `IT_EMPLOYEE_TASK_FILE_CATEGORY` (`it-employee-task-images`); PNG, JPEG and WebP; at
  most 10 MB each.
- **`deriveItEmployeeTaskStatus`**, the one copy of §2.2's rule.
- **Zod schemas** for every body and query, `.strict()`. An edit carries `version`.
- **DTOs:**
  - `ItEmployeeTaskCardDto`, for the board: no description, and each assignee only as
    `{ userId, name, step }`;
  - `ItEmployeeTaskDto`, `ItEmployeeTaskAssigneeDto` and `ItEmployeeTaskAttachmentDto`;
  - `ItEmployeeTaskThreadEntryDto` and `ItEmployeeTaskPersonDto`.
- **`abilities`** come on every card and on the task. The web reads them and never works out
  coverage itself: it has no reach data.

### 7.3 Screenshots

- **Category.** The file category `it-employee-task-images` (PNG, JPEG, WebP; at most 10 MB; kept
  with no expiry, as the task is) is ensured the first time a screenshot asks for it. That is
  `vehicleCheckPhotoCategory()`'s rule.
- **Ownership and the authorizer.** Every screenshot is a platform file owned by
  `{ moduleId: 'it', entityType: 'employeeTask', entityId: <task id> }`, whether it sits on the
  post or in a comment. Its `FileEntityAuthorizer` answers:
  - a read when the caller may open the task (§5.1);
  - a write when the caller may comment on it (§5.2).

  The platform's own file endpoints therefore ask IT before anyone reaches a screenshot.
- **Upload.** The bytes go through IT's routes (multer in memory, an outer cap of 15 MB per file),
  then `fileService.upload`.
  - A post screenshot, one per request, is linked with a conditional `$push` that enforces the cap
    of 10. A refused or late link withdraws the stored file, as vehicle checks do.
  - A comment's screenshots are stored first, then the comment row is written with them. If the
    row cannot be written, the stored files are withdrawn.
- **Reads.** `GET /:id/files/:fileId` checks the task, then that the file's owner is this task,
  then reads it through `fileService.readEntityOwnedBuffer`. The web turns each response into an
  object URL, as the vehicle-check report does, because a plain `<img src>` would carry no token.
- **In the browser:** an image up to 3 MB is sent as it is, so a screenshot's text stays sharp. A
  larger one is redrawn, its longest side at most 2,560 px, as a JPEG, by the shared
  `downscaleToJpeg`.

### 7.4 Web (`apps/web/src/modules/it/`)

- **API layer:** `api/employee-tasks-api.ts`. It is one file of query and mutation hooks, as the
  fingerprint pages keep theirs (`api/fingerprint-fleet-api.ts`), rather than adding to the shared
  `it-queries.ts`.
- **Pure rules** in `lib/employee-tasks.ts`, with a spec:
  - the columns, and what a drop means given the card's `abilities`;
  - the drag, following `operations/lib/crew-drag.ts`:
    - the dragged card's id comes from the page's own state, not from the drag data;
    - the whole board accepts the drag;
    - the move is decided at the drop;
    - a drop is never gated on a custom drag type.
- **Pages:**
  - `pages/EmployeeTasksPage.tsx`, the board;
  - `pages/EmployeeTaskPage.tsx`, the post and its thread.
- **Components:**
  - `EmployeeTaskCard` and `EmployeeTaskDialog`;
  - `EmployeeTaskThread` and `EmployeeTaskComposer` (text, pick, drop and paste);
  - `EmployeeTaskImages`, the thumbnails and the full-size view;
  - `TaskPeoplePicker`, multi-select, written after compliance's `PeoplePicker`. That picker is
    itself a per-module copy of Administrative Affairs' `EmployeePicker`, each over its module's
    own endpoint;
  - `EmployeeTaskStepBadge` and `EmployeeTaskStatusBadge`, with a spec in both locales.
- **Wiring:** routes, the sidebar row, the IT home chip (and the home's "has anything" check), the
  realtime invalidation map, the i18n file (English and formal Arabic), and the specs that list
  every route, board, remembered filter, i18n vocabulary and API contract.

### 7.5 Notifications, events and live updates

**Notification templates**, ensured by the new IT seed. Each is category `workflow`, in-app and
push:

| Template | To |
|---|---|
| `it.employeeTask.assigned` | each assignee added, at create or edit |
| `it.employeeTask.postponed` | the creator |
| `it.employeeTask.awaitingConfirmation` | the creator |
| `it.employeeTask.returned` | the assignees sent back |
| `it.employeeTask.confirmed` | every assignee |
| `it.employeeTask.cancelled` | every assignee |
| `it.employeeTask.commented` | the creator and every assignee, except the comment's author |

- **How they are sent.** After the commit, a failure is logged and never undoes the task change,
  as `purchase-request-notices.ts` does.
- **Where they open.** `ENTITY_ROUTES['it/employeeTask']` → `/it/employee-tasks/:id`.
- **Naming.** The keys follow the platform's `<module>.<entity>.<event>` notification keys; frozen
  §8.2's `it.ticketAssigned` style is older, and none of those templates exists yet.
- **Managers standing in.** A covering manager who is not the creator gets no notice; they see
  «بانتظار تأكيدك» on their live board (below). Finding every such holder would mean evaluating
  every assign-key holder's reach on every finish.

**Domain events**, emitted after the commit, as tickets emit theirs:
`it.employeeTask.created`, `.stepReported`, `.returned`, `.confirmed`, `.cancelled` and
`.commented`. Each is declared in the event catalog with a version-1 payload: task id, code, actor
and, where it applies, the assignee and the step. They are what an automation (a WhatsApp message
on a new task, for example) would trigger on; this design adds none.

**Live updates:**
- **The realtime topic** `it.employeeTask` is keyed on `itEmployeeTask.assign`. Its holders at
  section, department or branch scope join their branch rooms, and organization holders join the
  company room (`realtime-rooms.ts`).
- **Branch signals.** A task's audit row names no branch, so the service also sends one `update`
  per distinct assignee branch, as `signalVehicleCheck` does.
- **Everyone else.** Self-service holders, at `own`, join no room. Their board and an open task
  page read again every 30 seconds while the tab is visible, and on focus.

## 8. Not built here

- **Priorities, labels, checklists inside a task, recurring tasks, time tracking:** not asked for
  (§1.3 item 1).
- **Editing or withdrawing a comment's text.** A screenshot posted by mistake can be removed
  (§5.2); the words stay. Withdrawing a whole comment is a follow-up.
- **Email notifications** (§1.3 item 9).
- **Tasks for external accounts:** only employee logins can be assigned.

## 9. Risks and limits

- **Visibility through any one assignee.** A task that mixes a department manager's people with
  another department's is visible to that manager but not manageable by them (§5.2). That is the
  owner's one-task choice; the creator, or a manager whose key covers every assignee, manages it.
- **A section head's reach is their home section** (`ScopeSelector` has no list of sections). A
  supervisor of two sections needs department scope, or a delegation of a department-scoped role.
- **A transferred assignee** stays under their old unit on that task, so the old unit's managers
  keep it and the new unit's do not. Remedy: a manager removes the person and adds them again,
  which copies their placement afresh.
- **The creator loses the key or leaves.** The managers whose key covers every assignee still
  manage the task, and super-admin covers everyone. A task nobody else covers waits until someone
  is given the key at a wide enough scope.
- **An assignee leaves or is suspended.** The task page marks them «الحساب موقوف». A manager removes
  them, and the task can then be confirmed. Nothing is removed automatically: that would record a
  decision nobody took.
- **A removed assignee** can no longer open the task. Their earlier notification opens «هذه المهمة
  لم تعد متاحة لك».
- **Employees are not live.** They see changes within 30 seconds while the page is open, and at
  once on focus.
- **Load.** Assume, as an order of magnitude, a few hundred employees with the page open at once.
  At one board read per 30 seconds each, that is about ten indexed reads a second.
  - For an employee, each read is a handful of cards.
  - For a manager, it is up to 500 slim cards (no descriptions; assignees as id, name and step).
  - Polling stops while the tab is hidden.
- **Security.**
  - `GET /people` returns only names and ids of active employee logins inside the caller's assign
    scope: no codes, phones or national IDs.
  - Screenshots are private files, readable only by the task's readers, through IT's route or the
    platform's own file endpoints, both of which ask the authorizer.
  - A thread has no internal notes: every reader of the task reads every comment.

## 10. Amendments to the frozen IT design

- §0 scope: adds employee tasks (FR-23).
- §1, the platform study: Employee Self-Service and its widening; the realtime room rule for `own`
  grants.
- §2.1, numbering: `employeeTask:global`, `TSK-00001`.
- §2, a new §2.13 «مهمات الموظفين»: the two collections (§6), the read rule and its anchor on the
  assignees' placement rather than on a branch.
- §5: FR-23.
- §6, the states catalog: the task statuses and the assignee steps (§2.2).
- §7, screen permissions:
  - the row for `/it/employee-tasks` and `/it/employee-tasks/:id`;
  - the `/it` home row, which every employee now reaches with this one chip;
  - the data-scope paragraph, for the assignee-anchored scope.
- §8.1: the six `it.employeeTask.*` events.
- §8.2: the seven templates, and their naming.
- §9.1: tasks store names and placements of people, copied from their logins.
- §10, audit: the task's actions (`create`, `update`) with their thread types.
- §12, APIs: the `/it/employee-tasks` row; `GET /it/software/products` also opens on
  `itEmployeeTask.assign`.
- §17: a review-trail entry.

This PR edits `it-module-design.md` in place for these, as earlier sub-features did (for example
the vehicle checks' §2.12); this document keeps the reasoning.

## 11. Delivery plan (one branch, one PR)

1. **Contracts:** vocabularies, limits, the derived-status rule, schemas, DTOs, error codes,
   events; a spec.
2. **API:**
   - models (task, thread), repository (with the read rule), rules (+ spec), coverage test
     (+ spec), service, controller, routes;
   - screenshots: category, authorizer, upload and read;
   - people read; the software list's extra grant;
   - notifications (templates in the seed, the sending); events;
   - manifest (keys, page, route, collections, seed, file authorizer);
   - realtime topic and branch signals; seed-navigation row; the counts in the registry and seed
     specs;
   - an integration spec covering:
     - scope: own, section, department; the read union;
     - managers, a covering key, the creator who lost the key;
     - every step and every refusal;
     - comments with screenshots, and idempotency;
     - the ESS widening;
     - notifications sent.
3. **Web:**
   - the API file;
   - lib + spec;
   - components and the two pages;
   - routes and nav;
   - i18n;
   - the listing specs, and a screen spec in both locales.
4. **The frozen design's amendments** (§10).
5. **Checks and handover:**
   - the full checks;
   - a browser check in Arabic and English, light and dark, and at phone width;
   - an adversarial review;
   - the PR, shown to the owner before merging.

## 12. Review

To be recorded after the review completes.
