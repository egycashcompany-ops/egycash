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
- Employee Self-Service widened with an IT key (frozen §1, §7) — undone on 2026-12-29 (§15);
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
   - *Changed on 2026-12-29 (§15): the key left self-service; the module gives it to the people who
     have a use for the page.*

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
5. **Nobody confirms their own work.** *Changed for the creator on 2026-12-14 (§14): the owner wants
   the creator able to give a task to themselves, and they then confirm it.*
   - ~~The creator cannot assign themselves («للأشخاص التابعين ليه»: to the people under them).~~
     Only the creator gives a task to themselves; another manager never adds themselves by an edit
     (§14).
   - A person who is an assignee on a task never acts as its manager — unless they are its creator
     (§14).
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
11. **The picker lists only active employee logins** inside the assigner's scope, ~~never the assigner~~
    the assigner too, marked «أنت» — except on an edit of a task someone else gave (§14).
    It names each with their employee code («يظهر هنا من لديهم حساب على ECMS فقط»: only people with
    an ECMS login appear here). An employee without a login cannot be given a task. The alternative,
    listing them greyed out, would show people nothing can be done for.
12. **The page lives in the IT section of the sidebar,** as he asked («فى الـ IT»). Every employee login
    therefore gets an IT section holding this one page; the IT home shows such a reader only its chip.
    The alternative is a self-service entry, outside IT.
13. **Closed tasks are read-only.** Nobody can comment on or add screenshots to a confirmed or cancelled
    task, and the thread stays as it was when the task closed; the one change a closed task allows is
    a manager removing an image (item 15). The alternative, comments after closing, would let a
    "thank you" thread grow under every finished task.
14. **«مكتملة» on the board holds 30 days** of confirmed tasks; a search reaches older ones. The
    alternative, every confirmed task, would grow the board without end.
15. **A screenshot posted by mistake can be removed:** by whoever posted it or by a manager while the
    task is open, and by a manager after it closes, since a sensitive image may be noticed late. Its
    place shows «أُزيلت الصورة» (image removed), and the thread records who removed it. The
    alternative, no removal, would keep a sensitive screenshot in front of every reader.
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
| manager («المسؤول عن المهمة») | a role on one task, not a job title: the creator while they hold the assign key, or a holder of the assign key at `creatorScope` or wider that covers every assignee (§5.2); never an assignee of that task, unless the creator (§14) |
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
| picker hint | «يظهر هنا من لديهم حساب على ECMS فقط» | Only people with an ECMS login appear here |
| refused drop | «لا يمكن نقل مهمة لست مكلَّفًا بها» | You cannot move a task you are not assigned to |
| refused drop (manager) | «يؤكّد المسؤول المهمة أو يعيدها من «بانتظار التأكيد» فقط» | A manager confirms or returns a task only from «Awaiting confirmation» |
| refused drop (back to new) | «لا تعود المهمة إلى «جديدة»» | A task does not go back to «New» |
| refused drop (closed) | «المهمة مغلقة» | This task is closed |
| one of several finished | «سُجّل أنك أنهيتها — بانتظار الباقين» | Recorded as finished — waiting for the others |
| unreadable image | «تعذّرت قراءة الصورة» | The image could not be read |
| empty, assigned to me | «لا توجد مهام مسندة إليك» | No tasks are assigned to you |
| empty, created by me | «لم تُسند مهام بعد. اضغط «مهمة جديدة» لإسناد مهمة» | You have not assigned any tasks. Press «New task» to assign one |
| no longer available | «هذه المهمة لم تعد متاحة لك» | This task is no longer available to you |

The page's name uses «مهمات», as the owner wrote it; sentences use «المهام». Both are correct plurals.

## 3. What the user sees

`/it/employee-tasks`, «مهمات الموظفين», in the IT section of the sidebar, with the `briefcase` icon,
which no other IT row wears, after «شبكة أجهزة البصمة». A task opens at `/it/employee-tasks/:id`, as a ticket opens at
`/it/tickets/:id`.

### 3.1 The header

The header carries the title, the IT breadcrumb, and «مهمة جديدة» for holders of the assign key.
Under it:
- **Three views.** A view only narrows what the server already allows; it is never a permission
  boundary.
  - «المسندة إليّ» (`assignedToMe`): the tasks the reader is an assignee of. It is the default for a
    reader without the assign key.
  - «التي أسندتها» (`createdByMe`): the tasks the reader created. It is offered to holders of the
    assign key, to anyone whose board shows a task they created, and whenever the URL names it: the
    web cannot otherwise know who has created a task.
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

The board has six columns (§2.2), each with its count, 288 px wide as Trello's are. When they are
wider than the screen — on most laptops, beside the sidebar — the board scrolls sideways inside
itself, as Trello's does, and the page never does. On a phone (under 640 px) the columns stack.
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
Nobody is both an assignee and a manager of one task (§1.3 item 5) — except its creator, whose drops
§14 sets out — so a drop has one meaning:
- **an assignee** dropping the card on a column sets their own step:
  - «تم الاستلام» → `received`;
  - «قيد التنفيذ» → `working`;
  - «مؤجلة» → `postponed`, and asks for the reason;
  - «بانتظار التأكيد» → `finished`, and offers the note;
- **a manager** dropping a card from «بانتظار التأكيد»:
  - on «مكتملة» opens the confirm dialog, with its optional note, because a confirmation is final;
  - on «قيد التنفيذ» returns it, and asks for the note and for who goes back;
- **anything else** is refused, with one of the "refused drop" messages (§2.3):
  - an assignee dropping on «مكتملة» or «ملغاة» gets the manager message (a creator who may confirm
    the task confirms it on «مكتملة», §14);
  - an assignee dropping on «جديدة» gets «لا تعود المهمة إلى «جديدة»»;
  - any drop of a confirmed or cancelled card gets «المهمة مغلقة».

The card carries only the next-step button and «بانتظار تأكيدك» (§3.2). Every other move is a button
on the task page: all the step choices, and confirm, return, edit and cancel.

When one assignee of several finishes, the card may stay where it is, and the toast says «سُجّل أنك
أنهيتها — بانتظار الباقين».

### 3.4 The task page: a post and its thread

`/it/employee-tasks/:id` reads top to bottom:
1. **The post:**
   - the creator's name and the time it was posted;
   - the code, the title, the description, the program and the due date;
   - its images, as thumbnails, each opening full size.
2. **The people:** each assignee with their step, its time and its note.
   «الحساب موقوف» marks a login that is no longer active, so a manager knows to remove that person
   before confirming.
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

**A paste** (Ctrl+V) adds the images on the clipboard, except when it lands in a text field and the
clipboard also holds real text. A copy from Excel or Word puts a picture of the cells beside the
text, and the text is what was meant, so the field's own paste runs. A lone link is not real text
when the markup beside it shows no words: a browser's «Copy image» writes the image's address and
an `<img>` beside the image, and the image is what was meant. A spreadsheet cell holding only a link
shows that link in its markup, so it stays text. While the dialog or the comment box is open, a file let go outside its drop zone does
nothing, so the browser cannot open the file in the app's place and lose the form.

**Images upload one at a time,** each with its own progress:
- the post's images right after the task is saved;
- a comment's right after the comment is posted.

If an image fails, the task or comment still stands. The dialog or composer says which image
failed and offers «إضافة صورة» to try again, for 30 minutes after the post or comment was made.

**While a comment is on its way** (posting, or its images going up, from the very frame of the
press), the comment box takes no
typing, pick, drop, paste or Ctrl+Enter. A comment's images are exactly those in the box when it was
sent: they are what is uploaded, and what leaves the box once up. None of them is offered for removal
while they go up, nor are a new task's images once it is saved. While a picked image is still being
prepared (§7.3), typing and more images go on; only Send and Ctrl+Enter wait for it.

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

**Self-service.** *(Until 2026-12-29. Since then §15 says who holds the view key.)*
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
administrator he asks, gives it in a role at the scope of §1.3 item 17. An account without an
employee login also needs `itEmployeeTask.view` (at `own`) for the page and its sidebar row, which
are guarded on the view key (§7.4); ~~every employee login holds it through self-service~~ an employee
login that holds the assign key is given it (§15). At `own`
the assign key covers nobody: the picker is empty and a create is refused.

### 5.2 Who covers whom, and who manages

**`assignCovers(ctx, assignee)`** decides whether the caller's assign key reaches one assignee's
stored placement:
- `section`: the holder's section and the assignee's `sectionId` are both set and equal;
- `department`, `branch`, `organization`: `keyCoversUnit(ctx, 'itEmployeeTask.assign',
  assignee.branchId, assignee.departmentId)`. This is the function behind `keyReachesBranch`, which
  IT's asset moves use; here it is called with the assignee's department too;
- `own`: never;
- an assignee with no `branchId` is covered only at `organization`. This is checked first, so it
  holds for a section holder too.

`keyCoversUnit` returns false for `section`, which is why the section case is spelled out.

**A reader manages a task** when all of these hold:
- they hold `itEmployeeTask.assign`;
- they are not one of its assignees, unless they are its creator (§14);
- they are the creator, or their assign key's scope is `creatorScope` or wider and `assignCovers`
  holds for every assignee.

The scopes here are the ones the key is *held* at (`scopeOf`). At `organization` the command bar's
branch narrowing does not apply, so the picker, the assignee check and `assignCovers` agree.
`creatorScope` records the held scope too.

**Choosing assignees** (create and edit) reads the added people through `userService.list` under
the assign key's held selector, with the ids asked for (`holderIds`). Then it classifies them:
1. at `own`, nobody can be chosen and the read is not run (403 `IT_EMPLOYEE_TASK_OUT_OF_SCOPE`);
2. *(removed on 2026-12-14, §14)* the caller may be among them;
3. an id missing from the answer is outside the key's reach → 403 `IT_EMPLOYEE_TASK_OUT_OF_SCOPE`;
4. a person found who is not an active employee login (`kind: 'employee'`, `status: 'active'`) →
   422 `IT_EMPLOYEE_TASK_NOT_ASSIGNABLE`;
5. a person who does not hold `itEmployeeTask.view`, checked through
   `rbacService.getEffectivePermissions` (at most 20 calls, cached), → the same 422. These are the
   accounts the HR-only confinement restricts to HR (§9).

The picker (`GET /people`) runs the same read with `kind: 'employee'`, `status: 'active'` and the
caller ~~excluded (`excludedIds`)~~ included (§14), and shows names and codes only.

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
- ~~the creator is never an assignee~~ only the creator adds themselves (422
  `IT_EMPLOYEE_TASK_SELF_ASSIGN` for anyone else, §14);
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
  edit gets `StaleDocumentError` (409): the page reloads the task and says «تغيّرت المهمة — أُعيد
  تحميلها». The form is then rebased on the fresh task (`rebaseTaskEdit` in `lib/employee-tasks.ts`):
  a field the user did not change takes the fresh value, a field they changed keeps theirs, and the
  assignees are the fresh list with the user's own additions and removals applied. A second save
  therefore sends only what this user meant, never an undoing of the other change.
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
| `clientRequestId` | string (UUID) | sent by the create form; unique with `createdBy` (`ux_creator_request`), so a double tap creates one task and returns it. Another user's id can never collide with it |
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
  - `assigneeUserId` and `assigneeNames: { ar, en }`, for a step, an addition, a removal or a
    return (a removed person is no longer in `assignees[]`, so their name is kept here);
  - `fromStep`, `toStep`;
  - `body` (1–2,000), for a comment;
  - `fileId`, for `imageRemoved`;
  - `clientRequestId`, with a partial unique index on (`subjectId`, `actorUserId`,
    `clientRequestId`), so the same author's repeat is stored once and another author's id never
    collides.
- **A create** writes one `created` row. **An edit** writes `edited` only when the title, the
  description, the program or the due date changed, and one `assigneeAdded` or `assigneeRemoved`
  row per person added or removed.
- **A return** writes one `returned` row per person sent back, each with the note, and clears
  those people's own step note (their earlier «أنهيتها» note no longer describes the work).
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
| `GET /people` | assign | `ListItEmployeeTaskPeopleQuery` (`search`, `page`, `pageSize` ≤ 20) → active employee logins the caller's assign key reaches, the caller among them (§5.2, §14): `{ userId, name, code }`. Empty at `own`, without a query. | 400 |
| `GET /:id` | view or assign | The task, with `abilities` and each assignee's `loginActive` | 404 |
| `GET /:id/thread` | view or assign | The thread, oldest first: `page`, `pageSize` ≤ 100 | 404 |
| `GET /:id/images/:fileId` | view or assign | One image, in place. The file must be one of this task's images and not removed. `Cache-Control: private, max-age=31536000, immutable`, since a file id never changes | 404 |
| `POST /` | assign | Create (`CreateItEmployeeTask`). The same creator's repeated `clientRequestId` returns the first task (200) | 400; 403 `IT_EMPLOYEE_TASK_OUT_OF_SCOPE`; 422 `IT_EMPLOYEE_TASK_NOT_ASSIGNABLE`, `IT_EMPLOYEE_TASK_PROGRAM_UNKNOWN` |
| `PATCH /:id` | assign + manager | Edit (`UpdateItEmployeeTask`, with `version`). A `programId` sent is checked and snapshotted again; one left out is not | 404; 403 `IT_EMPLOYEE_TASK_NOT_MANAGER`, `…_OUT_OF_SCOPE`; 409 `STALE_DOCUMENT`; 422 `IT_EMPLOYEE_TASK_CLOSED`, `…_SELF_ASSIGN`, `…_NOT_ASSIGNABLE`, `…_PROGRAM_UNKNOWN` |
| `POST /:id/step` | view + assignee | `{ step, note? }` | 404; 403 `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`; 409 after three stale writes; 422 `…_CLOSED`, `IT_EMPLOYEE_TASK_NOTE_REQUIRED` (postponed without a note) |
| `POST /:id/confirm` | assign + manager | `{ note? }` | 404; 403 `…_NOT_MANAGER`; 422 `IT_EMPLOYEE_TASK_NOT_AWAITING`, `…_CLOSED` |
| `POST /:id/return` | assign + manager | `{ note, assigneeUserIds? }` | as confirm; 400 an id that is not a finished assignee |
| `POST /:id/cancel` | assign + manager | `{ note }` | 404; 403 `…_NOT_MANAGER`; 422 `…_CLOSED` |
| `POST /:id/comments` | view or assign + participant | `{ body, clientRequestId }`, `body` 1–2,000 characters. The same author's repeated `clientRequestId` returns the first comment (200) | 404; 403 `IT_EMPLOYEE_TASK_NOT_PARTICIPANT`; 422 `…_CLOSED` |
| `POST /:id/images` | view or assign + §5.2 image rule | Multipart through IT's `signedCopyUpload()` (field `file`, one file, 15 MB outer cap): the image, `clientFileId` (UUID) and `commentId` (absent for the post). A repeated `clientFileId` adds nothing (200). At most 10 images on the post and 6 per comment, counting removed ones (§9, "bound what one person can add"). | 404 (also a `commentId` that is not a comment of this task); 403 `IT_EMPLOYEE_TASK_NOT_UPLOADER` (someone else's post or comment); 422 `…_CLOSED`, `IT_EMPLOYEE_TASK_UPLOAD_WINDOW` (past 30 minutes), `IT_EMPLOYEE_TASK_TOO_MANY_FILES`, `FILE_TOO_LARGE`, `FILE_TYPE_NOT_ALLOWED` |
| `DELETE /:id/images/:fileId` | view or assign + uploader or manager | Marks the image removed (a conditional update that leaves `__v` alone), soft-deletes the file, and appends an `imageRemoved` row. On a closed task, a manager only | 404; 403 `IT_EMPLOYEE_TASK_NOT_UPLOADER` |

**Error codes:**
- **New, in the central catalog** (`packages/contracts/src/errors/index.ts`):
  - **403**, the caller lacks that role on this task, or a person is outside the assign key's reach:
    `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`, `…_NOT_MANAGER`, `…_NOT_PARTICIPANT`, `…_NOT_UPLOADER`,
    `…_OUT_OF_SCOPE`;
  - **422:**
    - `…_CLOSED`: the task is confirmed or cancelled;
    - `…_NOT_AWAITING`: a confirm or return before every assignee finished;
    - `…_SELF_ASSIGN`: an edit adds its caller, who is not the task's creator (§14);
    - `…_NOT_ASSIGNABLE`: the person is not an active employee login, or does not hold the view key;
    - `…_NOTE_REQUIRED`: postponed without a note;
    - `…_UPLOAD_WINDOW`: an image past the 30 minutes;
    - `…_TOO_MANY_FILES`: past the post's 10 or a comment's 6;
    - `…_PROGRAM_UNKNOWN`: the `programId` names no active software product.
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
CreateItEmployeeTaskCommentSchema { clientRequestId: uuid, body: string(1..2000) }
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
                    program: {id, name, publisher}|null,
                    assignees: ItEmployeeTaskAssigneeDto[], images: ItEmployeeTaskImageDto[],
                    confirmed: {by, name, at, note}|null, cancelled: {by, name, at, note}|null,
                    createdAt }
ItEmployeeTaskAssigneeDto { userId, name, code, step, note, stepAt, loginActive }
ItEmployeeTaskImageDto    { fileId, commentId, fileName, mime, size, uploadedBy, uploadedAt,
                            removed: boolean }
ItEmployeeTaskThreadEntryDto { id, type, at, actor: {userId, name}|null,
                               assignee: {userId, name}|null, fromStep, toStep, body, note,
                               fileId }
ItEmployeeTaskPersonDto   { userId, name, code }
ItEmployeeTaskEventName = 'it.employeeTask.created' | 'it.employeeTask.statusChanged'
ItEmployeeTaskCreatedPayloadV1       { taskId, code, assigneeUserIds }
ItEmployeeTaskStatusChangedPayloadV1 { taskId, code, from, to }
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
  - `delete`: the caller manages the task, or IT's removal route has just marked one of the caller's
    own images removed (an entry with `removedBy` = the caller whose file is still live), or IT's
    own withdrawal of the caller's upload is running (below).

  The authorizer is told the task, not the file, so it cannot check one image's poster itself. That
  is why IT's route checks the poster (§5.2), marks the image removed, and only then deletes the file.

  The withdrawal case: when the `$push` after an upload matches nothing, the stored file must be
  withdrawn, and a comment's author who does not manage the task would otherwise be refused. That
  one `softDelete` call runs inside an `AsyncLocalStorage` mark naming the task and the caller
  (`employee-task-images.ts`), and the authorizer accepts the caller's delete only while that mark
  is set. The platform's `/files` routes never set it.

  The platform's own file endpoints ask the same questions, so a reader cannot remove someone else's
  image there either. What remains, for platform administrators only:
  - a participant holding `file.edit` could replace, archive or relabel an image through those
    endpoints;
  - one holding `file.delete` could, in the moment after removing one of their own images, remove
    another of that task's files;
  - `file.purge`, the audited break-glass key, is asked as a write.

  Self-service holds none of these keys.
- **Uploads.** An image goes through `signedCopyUpload()`, then `fileService.upload`, then one
  conditional `$push` onto `images[]`. The `$push` requires all of these:
  - the task is not closed;
  - the `clientFileId` is not there yet;
  - the post or the comment has fewer than its cap, removed images included.

  If the `$push` matches nothing, the stored file is withdrawn, as vehicle checks do. A repeat of the
  same `clientFileId` then answers with what is there, and anything else with the rule it broke.
- **Reads.** `GET /:id/images/:fileId` checks the task, then that the file is one of its images, then
  reads it through `fileService.readEntityOwnedBuffer`.
  - The answer can be cached for a year: a file id never changes.
  - The web keeps one object URL per file id, outside the polled queries, as the vehicle-check
    report does, because a plain `<img src>` would carry no token. An image shown is never read
    again.
  - A failed read — a virus scan still pending, a dropped connection — is read again after 2, 5
    and 15 seconds, then every 30 seconds, at most 10 reads in all (`createTaskImageReader`). A 403
    or 404 is final. A click on an image that could not be shown reads it again at once.
- **In the browser,** before upload:
  - a PNG or WebP of up to 3 MB is sent as it is, so a screenshot's text stays sharp;
  - a JPEG is always redrawn, which drops a camera photo's location data;
  - any image over 3 MB is redrawn, its longest side at most 2,560 px, as a JPEG, by the shared
    `downscaleToJpeg` (`apps/web/src/shared/lib/image-downscale.ts`);
  - a redraw lies on white, so a transparent screenshot does not turn black. The background is an
    option of `downscaleToJpeg`; the vehicle check's callers pass none and are unchanged;
  - an image the browser cannot decode is refused with «تعذّرت قراءة الصورة».

### 7.4 Web (`apps/web/src/modules/it/`)

- **The route guard.** Both routes and the sidebar row are guarded on `itEmployeeTask.view`, which
  ~~every employee login holds through self-service (§5.1)~~ the people of §15 hold.
- **The API layer:** `api/employee-tasks-api.ts`. It is one file of calls, query keys and hooks, as
  the fingerprint pages keep theirs (`api/fingerprint-fleet-api.ts`), and it has its own contract
  spec.
  - The board and the task page read again every 30 seconds while the tab is visible
    (`refetchInterval`, which React Query pauses in the background), and on focus.
  - A failed read with the board, the task or its thread already on screen leaves the page as it
    is — a typed comment, its images, an open image and an open dialog with it. The global handling
    says what failed, and the next read draws it afresh.
  - A 404 or 403 on the task is final (`taskReadIsLost`): the reader was taken off it, or lost both
    keys. The page takes the task off, says «هذه المهمة لم تعد متاحة لك» for the 404 and shows the
    error for the 403, and stops asking — on a timer, on focus and on reconnecting. Only a read that
    answers brings the task back: a later failure of another kind fails as the loss
    (`keepTaskLoss`), kept beside the task's query — whether or not the task was ever shown — so
    every page opened on the task sees it, until the query goes (garbage-collected, or the cache
    cleared at sign-out). Only the task query's latest read writes the loss: a read cancelled for a
    newer one, settling late, changes nothing. The thread keeps no loss of its own and keeps
    polling: a thread read refused for good asks for the task at once, so the page leaves without
    waiting, and a refusal that passes mends itself at the thread's next read. A task lost before
    and read again — the page opened on it once more, or Retry — shows the loading state until the
    answer, rather than the old loss first.
  - The search box and the address keep exactly what was typed, blanks included; the query sends
    the trimmed text, at most `IT_EMPLOYEE_TASK_SEARCH_MAX` (100) characters of it, so a long
    search is cut, never refused.
  - A person who taps a notification opens the task with a fresh read.
  - The thread is read whole, 100 entries a page, at most 20 pages (2,000 entries).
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
check reads them; the IT seed ensures them. Each is category `workflow`, priority `normal`, with no
expiry (`defaultExpiryHours: null`), and lists its `variables`. Who acted is one variable, `by`. A
template renders one `data` map into both languages, and the platform requires every declared
variable to appear in both (`contentAgreesWithVariables`, which the template screen enforces), so a
`byAr` that the English text never says would make the template impossible to edit. Each notice is
therefore sent once per reading language (`userService.localesAmong`), each group with the name in
its own language, as HR's announcements do (`hr/announcements/send-localised.ts`). A stored notice
holds the name in its recipient's language only. `excerpt` is the comment's first 120 characters.

| Key (`ItEmployeeTaskTemplates`) | To | Channels | Subject (ar / en) | Body (ar / en) |
|---|---|---|---|---|
| `it.employeeTask.assigned` | each assignee added, at create or edit | in-app, push | «مهمة جديدة: {{code}}» / New task: {{code}} | «أسند إليك {{by}} المهمة «{{title}}».» / {{by}} assigned you «{{title}}». |
| `it.employeeTask.awaitingConfirmation` | the creator | in-app, push | «بانتظار تأكيدك: {{code}}» / Awaiting your confirmation: {{code}} | «أنهى جميع المكلَّفين المهمة «{{title}}».» / Everyone finished «{{title}}». |
| `it.employeeTask.returned` | the assignees sent back | in-app, push | «أُعيدت إليك المهمة {{code}}» / {{code}} was returned to you | «أعاد {{by}} المهمة «{{title}}»: {{note}}» / {{by}} returned «{{title}}»: {{note}} |
| `it.employeeTask.commented` | the creator and every assignee, except the comment's author | in-app | «تعليق جديد على {{code}}» / New comment on {{code}} | «{{by}}: {{excerpt}}» / {{by}}: {{excerpt}} |

- **Who is left out.** A recipient who no longer holds `itEmployeeTask.view` or
  `itEmployeeTask.assign` (for example an account the HR-only confinement restricted after it was
  assigned, §9) gets no notice, because a notice carries the task's title and a comment's text. A
  deleted account gets none either. The recipients are read in one query with their language
  (`userService.readersAmong`), and their permissions through RBAC's cache, as the assignee check
  reads them (§5.2, step 5).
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
session })`), so an automation never misses one.

Where they are declared:
- The names, the `ItEmployeeTaskEventName` type and the two `…PayloadV1` schemas live in the
  module's contracts file (§7.2).
- `catalog.ts` imports them into `IT_EVENT_PAYLOAD_SCHEMAS`, whose key type widens to `ItEventName
  | ItEmployeeTaskEventName`, as Security's does.
- It gains the entity `employeeTask` («مهمة موظف» / Employee task) in `EVENT_ENTITY_NAMES`; the
  action words `created` and `statusChanged` exist.

This design adds no automation.

**Live updates.** There is no realtime topic. `it.employeeTask` is listed in
`REALTIME_EXCLUDED_ENTITIES` with the reason "polled — the employee tasks pages read again every 30
seconds while visible", beside the fingerprint pages. The service writes its audit `entityRef` as a
literal (`{ moduleId: 'it', entityType: 'employeeTask', … }`), which is what that registry's spec
scans for. How readers see changes is in §7.4.

**Audit.** The task's create, edit, steps and manager actions are audited (`create`, `update`). A
comment, an image added and an image removed are recorded by their thread row; the Files service
audits each file it stores or deletes.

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
  covers everyone. The "every assignee finished" notice still goes only to the creator. A stand-in
  sees «بانتظار تأكيدك» on their board, where «كل المهام» is the default view for assign-key holders.
  Telling stand-ins directly would mean finding every holder whose reach covers the task, a check of
  each holder's grants for a rare case.
- **An assignee leaves, or loses the page.**
  - A login that is no longer active is marked «الحساب موقوف».
  - An account the HR-only confinement restricts to HR (`apps/api/src/hr-only-access.ts`, a short
    list set by the operator) loses the view key. It cannot be chosen for a new task (§5.2). If it
    is confined after being assigned, its step simply stays at «لم تُستلم بعد».

  Either way a manager removes the person, and the task can then be confirmed. Nothing is removed
  automatically: that would record a decision nobody took.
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
  - **When it stops:** polling stops while the tab is hidden, and for good on a task lost to its
    reader (§7.4). An image shown is fetched once per file id and then served from the browser; one
    that failed is read at most 10 times in all (§7.3).
- **Storage.** Screenshots are kept as long as their task. A heavy year might bring 5,000 tasks,
  with 5 images each at about 300 KB after the browser's redraw: some 7.5 GB a year in object
  storage. The cap per post (10) and per comment (6), and the 30-minute window, bound what one person
  can add to one post or comment. They do not bound the number of comments.
- **Search** is a scan over title and code, within the reader's scope. It needs at least 2
  characters and the web waits for typing to pause, and no index serves it. At this size that is
  acceptable; a text index is the remedy if it is not.
- **Security.**
  - `GET /people` returns the name and the employee code of active employee logins inside the
    caller's assign scope. It returns no phone numbers or national IDs.
  - Images are private files, readable only by the task's readers.
  - Removal is limited to the person who posted the image or a manager on IT's route. On the
    platform's own file routes, the remaining exposure is the administrator keys listed in §7.3.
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

**Gate after every step.** These pass, in every workspace:
- `npm run typecheck`;
- `npm run lint`;
- `npm run test`.

**Before the PR,** also every other check `.github/workflows/ci.yml` runs:
- `npm run build`;
- `node scripts/gen-permission-matrix.mjs --check`;
- `node scripts/check-page-registry.mjs`;
- `node scripts/automation-templates.mjs`;
- `node scripts/check-formal-arabic.mjs`;
- `node scripts/check-flag-expiry.mjs`;
- `node scripts/check-secrets.mjs`;
- `node scripts/dependency-audit.mjs`.

**Order.** Each step leaves the code green:
- the navigation row arrives with the web (step 3), because `it-routes.spec.ts` fails on a row
  whose route is not declared;
- `ENTITY_ROUTES` arrives with the web too, because every route there is one the web client
  declares (`notification-target.ts`).

### Step 1 — contracts (done)

| File | Change |
|---|---|
| `packages/contracts/src/modules/it-employee-tasks.ts` | **Create:** §7.2. Vocabularies, limits, `deriveItEmployeeTaskStatus`, schemas, DTOs, `ItEmployeeTaskTemplates`, `ItEmployeeTaskEvents`, `ItEmployeeTaskEventName`, the two event payload schemas |
| `packages/contracts/src/modules/it-employee-tasks.spec.ts` | **Create:** the derived-status rule in its own order: all finished → `awaitingConfirmation`; working + postponed → `inProgress`; postponed + pending → `postponed`; finished + postponed → `postponed`; finished + pending → `inProgress`; received + pending → `received`; all pending → `new`. Also every schema's limits, `ReportItEmployeeTaskStep` refusing `pending`, and the people and thread page caps |
| `packages/contracts/src/index.ts` | **Modify:** export the new file |
| `packages/contracts/src/errors/index.ts` | **Modify:** the 13 `IT_EMPLOYEE_TASK_*` codes of §7.1 (5 at 403, 8 at 422) |

### Step 2 — API (`apps/api/src/modules/it/employee-tasks/`)

| File | Change |
|---|---|
| `employee-task.model.ts` | **Create:** `it_employee_tasks` (§6.1), and the thread model through `buildItTimelineModel` with the typed columns of §6.2 |
| `employee-task.repository.ts` | **Create:** the read rule's `$or` (§5.1); the board read and its counts; the conditional image `$push`, the image removal and the comment update; `collectionReady` |
| `employee-task-rules.ts` + `employee-task-rules.spec.ts` | **Create:** §5.3 as pure functions. The spec covers every move, every refusal, and the return's assignee list |
| `employee-task-coverage.ts` + `employee-task-coverage.spec.ts` | **Create:** `assignCovers` and `managesTask` (§5.2). The spec covers every held scope; a null branch, department or section on either side; the stand-in rule (a section holder under a department creator refused, a department holder over a section creator allowed); never an assignee; organization not narrowed by the command bar |
| `employee-task-people.ts` | **Create:** the picker, and the assignee check with its five-step classification (§5.2), over `userService.list` (`holderIds`, `excludedIds`, `kind`, `status`) and `rbacService.getEffectivePermissions` |
| `employee-task-images.ts` | **Create:** the file category; the authorizer (`understandsDelete: true`, §7.3); upload, read, removal |
| `employee-task-templates.ts` | **Create:** the four templates of §7.5 |
| `employee-task-notices.ts` | **Create:** the senders, after the commit, logging failures at `warn` |
| `employee-task.seed.ts` + `employee-task-seed.spec.ts` | **Create:** ensure the four templates, then `addSystemRoleGrants('employee-self-service', ['itEmployeeTask.view'])`. The spec pins that every template key a sender uses is one the seed ensures, and that the widening is called |
| `employee-task.service.ts`, `employee-task.mappers.ts` | **Create:** the actions; `abilities`; the events, through the outbox (§7.5); the three-attempt retry (§5.4) |
| `employee-task.controller.ts`, `employee-task.routes.ts`, `index.ts` | **Create:** the routes of §7.1 |
| `apps/api/src/modules/it/it.module.ts` | **Modify:** `declarePermissions('it', 'itEmployeeTask', { en: 'Employee tasks', ar: 'مهمات الموظفين' }, ['view'], [{ action: 'assign', name: (§2.3) }], 'it.employee-tasks')`; the page (`sortOrder` 120, after the fingerprint page's 110); the route prefix `/it/employee-tasks`; the two collections; `seed`; the authorizer |
| `apps/api/src/modules/it/software/product.routes.ts` | **Modify:** `GET /` and `GET /:id` gain `itEmployeeTask.assign` |
| `apps/api/src/platform/realtime/realtime-registry.ts` | **Modify:** `it.employeeTask` in `REALTIME_EXCLUDED_ENTITIES`, with the reason of §7.5 |
| `packages/contracts/src/events/catalog.ts` | **Modify:** the two payload schemas imported into `IT_EVENT_PAYLOAD_SCHEMAS`, its key type widened to `ItEventName \| ItEmployeeTaskEventName`; `employeeTask` in `EVENT_ENTITY_NAMES` |
| `packages/contracts/src/events/catalog.spec.ts` | **Modify:** `...Object.values(ItEmployeeTaskEvents)` joins `IT_EVENT_CONSTANTS`, so "invents nothing" sees them declared |
| `apps/api/src/org-catalog-migration/references.spec.ts` | **Modify:** the pinned list of department ids inside arrays gains `it_employee_tasks.assignees.departmentId` |
| `apps/api/src/platform/kernel/page-registry.spec.ts` | **Modify:** pages 94 → 95; permissions 343 → 345; assigned 316 → 318; unassigned stays 27; `it` 13 → 14 |
| `apps/web/src/modules/it/it-api-contract.spec.ts` | **Modify:** the software list's pinned gate gains the assign key |
| `apps/api/src/hr-only-access.ts`, `apps/api/tests/integration/hr-only-access.spec.ts` | **Modify (comments only):** self-service now also carries an IT key, which the HR-only copy drops |

**The integration spec** (`apps/api/tests/integration/it-employee-tasks.spec.ts`, **Create**).

*Its fixtures* follow `it-vehicle-checks.spec.ts`:
- a replica-set Mongo, `mkUser`, `login`;
- branches, departments and sections created through the organization service, so placements are
  real paths;
- employee logins linked to an employee, holding self-service at `own`;
- assign-key roles at `section`, `department`, `branch` and `organization`;
- a view-only role at `branch`.

Notices are asserted by counting `NotificationModel` rows per user and template, as
`administration-purchase-requests.spec.ts` does.

*Each case gives its answer* (status, then code):
- **Scope:**
  - a section head creates for their section → 201;
  - a section head names someone in another section → 403 `IT_EMPLOYEE_TASK_OUT_OF_SCOPE`;
  - a department manager reads that task → 200, and confirms it once everyone finished → 200;
  - the section head confirms a task their department manager created → 403
    `IT_EMPLOYEE_TASK_NOT_MANAGER`;
  - a branch holder reads every task with an assignee in the branch, and manages a section head's
    task there;
  - a branch view-only reader reads it, and comments → 403 `IT_EMPLOYEE_TASK_NOT_PARTICIPANT`;
  - an employee's board holds only their own tasks;
  - a task outside every rule → 404 on every route;
  - a removed assignee → 404.
- **People and assigning:**
  - `GET /people` lists the caller (§14) and leaves out inactive logins, accounts that are not
    employee logins, and other scopes. Each row carries only `userId`, `name` and `code`. It
    answers an empty page at `own`;
  - the creator among the assignees, at create or by an edit → 201/200 (§14);
  - another manager adding themselves by an edit → 422 `IT_EMPLOYEE_TASK_SELF_ASSIGN`, the task
    unchanged and still theirs to manage (§14);
  - an inactive login in scope → 422 `IT_EMPLOYEE_TASK_NOT_ASSIGNABLE`;
  - an employee without the view key (a role mirroring the HR-only copy) → 422
    `IT_EMPLOYEE_TASK_NOT_ASSIGNABLE`;
  - 21 assignees → 400;
  - an unknown or inactive `programId` → 422 `IT_EMPLOYEE_TASK_PROGRAM_UNKNOWN`;
  - a create at `own` → 403 `IT_EMPLOYEE_TASK_OUT_OF_SCOPE`;
  - the same creator's repeated `clientRequestId` → 200, with one task; another user with the same
    id → 201, a second task.
- **Steps:**
  - each of the four steps → 200, with the derived status of §2.2;
  - `postponed` without a note → 422 `IT_EMPLOYEE_TASK_NOTE_REQUIRED`;
  - a non-assignee reporting → 403 `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`;
  - two assignees reporting at once → both 200;
  - a step that changes no status → no `statusChanged` in the outbox.
- **Manager actions:**
  - confirm before everyone finished → 422 `IT_EMPLOYEE_TASK_NOT_AWAITING`;
  - return with `assigneeUserIds` → only those go back to `working`, and one `returned` row each;
  - cancel → 200, `cancelled`;
  - a step, an edit, a comment or an image on a closed task → 422 `IT_EMPLOYEE_TASK_CLOSED`;
  - an edit with an old `version` → 409 `STALE_DOCUMENT`.
- **Abilities:** `report`, `manage`, `comment`, `confirm` and `addPostImages` as §7.2 defines them,
  for the creator, an assignee, a stand-in, a wide view reader and an employee.
- **Comments:**
  - a participant → 201;
  - an empty body → 400;
  - the same author's repeated `clientRequestId` → 200, with one row;
  - a comment while a confirm commits → 422 `IT_EMPLOYEE_TASK_CLOSED`, with no row written.
- **Images:**
  - post and comment images inside the window → 201;
  - after 30 minutes → 422 `IT_EMPLOYEE_TASK_UPLOAD_WINDOW`;
  - an 11th post image, or a 7th on a comment → 422 `IT_EMPLOYEE_TASK_TOO_MANY_FILES`, with no live
    file left;
  - twelve concurrent post uploads → exactly ten images, and no live file left for the others;
  - a PDF → 422 `FILE_TYPE_NOT_ALLOWED`;
  - an 11 MB PNG → 422 `FILE_TOO_LARGE`;
  - a repeated `clientFileId` → 200, adding nothing;
  - an image on someone else's comment → 403 `IT_EMPLOYEE_TASK_NOT_UPLOADER`;
  - a `commentId` of another task → 404;
  - another task's file id read here → 404;
  - a removed image read → 404;
  - removal by its poster → 200, and by a manager → 200, also after the task is confirmed;
  - removal by any other participant → 403 `IT_EMPLOYEE_TASK_NOT_UPLOADER`;
  - through the platform's `/files` routes: the authorizer's `read` for a reader, and its `delete`
    refused for a participant who is not a manager.
- **The board:**
  - the three views;
  - the program and assignee filters;
  - a task confirmed 31 Cairo days ago is absent, and found by a search;
  - cancelled tasks appear only with `includeCancelled`;
  - with 501 open tasks, 500 cards, `truncated: true`, and counts over all 501.
- **The software list:** it opens on the assign key alone → 200.
- **Self-service:** after the seed, the self-service role holds `itEmployeeTask.view`.
- **Notices and events:**
  - the four notices reach exactly the recipients in §7.5's "To" column;
  - the comment's author gets none;
  - `created` and `statusChanged` are in the outbox.

### Step 3 — web

| File | Change |
|---|---|
| `apps/web/src/modules/it/api/employee-tasks-api.ts` | **Create:** calls, query keys and hooks (§7.4) |
| `apps/web/src/modules/it/api/employee-tasks-contract.spec.ts` | **Create:** checks that every path the client calls exists on the API router, with the gate §7.1 names, in the way `it-api-contract.spec.ts` checks `it-api.ts` |
| `apps/web/src/modules/it/lib/employee-tasks.ts` + `employee-tasks.spec.ts` | **Create:** §7.4's pure rules. The spec covers every column drop for an assignee, a manager and a reader; the next-step button; and the image rule (PNG and WebP up to 3 MB kept, JPEG redrawn, over 3 MB redrawn, undecodable refused) |
| `apps/web/src/modules/it/pages/EmployeeTasksPage.tsx`, `apps/web/src/modules/it/pages/EmployeeTaskPage.tsx` | **Create** |
| `apps/web/src/modules/it/components/EmployeeTaskCard.tsx`, `EmployeeTaskDialog.tsx`, `EmployeeTaskActionDialogs.tsx` (postpone, finish, confirm, return, cancel), `EmployeeTaskThread.tsx`, `EmployeeTaskComposer.tsx`, `EmployeeTaskImages.tsx`, `EmployeeTaskBadges.tsx` (step and status), `TaskPeoplePicker.tsx` | **Create** (§7.4) |
| `apps/web/src/modules/it/pages/employee-tasks-screen.spec.tsx` | **Create:** the board and the task page in both locales: the six columns and their counts; a card's step button; the comment box absent for a reader; «المهمة مغلقة» on a closed task; the «المسندة إليّ» empty state |
| `apps/web/src/modules/it/routes.tsx` | **Modify:** the two routes, guarded on `itEmployeeTask.view` |
| `apps/web/src/modules/it/components/SoftwareProductPicker.tsx` | **Modify:** `allowed` also on `itEmployeeTask.assign` |
| `apps/web/src/modules/it/pages/ItHomePage.tsx` + `apps/web/src/modules/it/pages/it-home-screen.spec.tsx` | **Modify:** the chip (label `it.employeeTasks.title`, icon `briefcase`, last in the `pages` list); the `anything` check gains the view key. The spec adds "a reader of employee tasks alone sees only its chip" |
| `apps/web/src/shared/lib/errors.ts` | **Modify:** `FRIENDLY` text in both locales for the 13 new codes |
| `apps/web/src/platform/localization/i18n.ts` | **Modify:** the `it.employeeTasks.*` keys of §2.3, in English and Arabic, with the prefixes `step.*`, `stepAction.*`, `status.*`, `view.*` and `event.*` |
| `packages/contracts/src/platform/notification-target.ts` + `packages/contracts/src/platform/notification-target.spec.ts` | **Modify:** `ENTITY_ROUTES['it/employeeTask']` |
| `apps/api/src/seed-navigation.ts` | **Modify:** the IT row after «شبكة أجهزة البصمة», on `itEmployeeTask.view`, icon `briefcase` |
| `apps/api/src/seed-navigation.spec.ts` | **Modify:** 164 → 165 rows |
| `apps/api/tests/integration/auth-seed-login.spec.ts` | **Modify:** `SEEDED_APPLICATIONS` 164 → 165; IT 19 → 20 in the breakdown; the row's route listed |
| `apps/web/src/modules/it/it-routes.spec.ts` | **Modify:** the two paths and their guard |
| `apps/web/src/modules/it/pages/it-board-scroll.spec.ts` | **Modify:** both new pages in `NOT_BOARDS`. Its `BOARDS` are table registers with a pager; a column board is not one |
| `apps/web/src/shared/lib/remembered-filters-coverage.spec.ts` | **Modify:** the board remembers `view`, `program`, `assignee`, `cancelled` and `q`, the URL names of §3.1's view, program, assignee, «عرض الملغاة» and search; the task page remembers none |
| `apps/web/src/modules/it/it-i18n.spec.ts` | **Modify:** the step, step-action, status, view and event vocabularies |

### Step 4 — documents

- `docs/12-planning/it-module-design.md`: the amendments of §10.
- `CHANGELOG.md`: an entry under `[Unreleased]`.

### Step 5 — checks, review and handover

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
- **A fresh-context review of the built code.** Each finding is verified, then fixed or recorded
  with its reason. Any fix that changes behaviour updates this document's body in the same PR, and
  §12 gains a line for it.
- **The PR,** shown to the owner before merging.

## 12. Review

**2026-12-07**, preset Full of the [design-review skill](../../.claude/skills/design-review/SKILL.md).
Every reviewer ran as its own reviewer, none through a fallback. Three rounds were run:
1. **Round 1, on the first draft** (376 lines):
   - for scope and simplicity;
   - for whether a newcomer understands it (reading nothing else);
   - for design, structure and writing.
2. **Round 2, on the rewrite** (749 lines):
   - the newcomer and the design, structure and writing readers again;
   - scope and simplicity, comparing with round 1;
   - readiness, accuracy against the code, and writing, on the delivery plan.
3. **Round 3, on the rewrite of round 2's findings** (1,100 lines): scope and simplicity, readiness,
   accuracy against the code, and writing on the plan, as the skill re-runs a stage whose fixes
   changed the document materially.

No finding was dropped under the skill's four rules. Every Blocker and Major was fixed unless listed
below as contested.

**Round 1:** 3 Blockers, 38 Majors and 55 Nits across five reviewers, before merging duplicates. The owner's second message arrived during it and was
folded in. Its main fixes:
- managers could not see the tasks they were meant to manage. Fixed by the read rule's union of the
  view, assign and `own` scopes (§5.1);
- `keyCoversUnit` cannot test section scope. Fixed: `assignCovers` spells out the section case
  (§5.2);
- the HR directory has no section. Fixed: placements are copied from the login (§6.1);
- FR-22 was already used. Fixed: this is FR-23;
- no alternatives were weighed. Fixed: §4, and each default in §1.3 gives its alternative;
- the labels were Arabic only. Fixed: §2.2 and §2.3 give both languages and the code values;
- one person could be both assignee and manager. Fixed: nobody is (§1.3 item 5);
- the derived status contradicted itself, and the 500 cap was stated two ways. Fixed: one rule
  (§2.2), one cap (§7.1);
- the program picker was reinvented. Fixed: IT's `SoftwareProductPicker` and the software list are
  reused (§7.1);
- scope had crept past the request. Fixed: priorities, a "blocked" status, a return counter and two
  filters are dropped;
- the risks had no remedies. Fixed: §9 gives one for each.

**Round 2:** 4 Blockers, 53 Majors and 70 Nits across eight reviewers, before merging duplicates. Its main fixes:
- images had two upload paths. Fixed: one image per request through IT's existing intake (§7.1);
- the file authorizer let any reader delete through the platform's routes. Fixed: delete is its own
  intent (§7.3);
- accounts confined to HR could be given tasks they cannot open. Fixed: refused at assignment
  (§5.2);
- a narrower key could take over a wider key's task. Fixed: stand-ins need `creatorScope` or wider
  (§5.2);
- null placements could match each other. Fixed: they fail closed (§5.2);
- the stored `employeeId` pulled the collection into the workforce reset. Fixed: not stored (§6.1);
- the software list's route was misnamed, and its detail read and its picker's own check also needed
  the key. Fixed (§7.1);
- `GET /people` at `own` would have listed the accounts the caller created. Fixed: empty at `own`
  (§5.2);
- a comment could land on a task that had just closed. Fixed: the conditional update (§5.4);
- a double tap could create two tasks. Fixed: `clientRequestId` on create (§6.1);
- people with the same name could not be told apart. Fixed: the employee code (§2.1, §7.1);
- seven notifications, a realtime topic and six events. Cut to four notices, polling only and two
  events sent through the outbox (§7.4, §7.5);
- the card's image count had no source, and camera photos kept their location. Fixed (§6.1, §7.3);
- the board's counts were wrong when truncated. Fixed: they come from their own count (§7.1);
- wide view readers could comment and notify everyone. Fixed: comments are for participants
  (§1.3 item 16);
- the delivery plan named no files, counts, gates or cases. Fixed: §11;
- answer 4 was restated wrongly, and author choices were credited to the owner. Fixed (§1.1, §1.3).

**Round 3:** 0 Blockers, 13 Majors and 28 Nits across four reviewers, before merging duplicates. Its main fixes:
- the fallback "every assignee finished" notice could reach people who cannot confirm. Dropped: the
  notice goes to the creator, and stand-ins see the task on their board (§9);
- an image noticed late could not be removed after closing. Fixed: a manager may (§1.3 item 15);
- the authorizer cannot see which image a delete is about. Fixed: IT's route checks the poster,
  marks the image, and the authorizer accepts only that pending removal (§7.3);
- the single read could not tell `OUT_OF_SCOPE` from `NOT_ASSIGNABLE`, and organization scope was
  narrowed by the command bar. Fixed: five ordered steps on the held scope (§5.2);
- a comment of images alone could stay empty forever. Fixed: a comment always has text (§7.1);
- the create and comment repeat rules differed, and one 409 could never happen. Fixed: one rule, per
  author, and `REQUEST_REUSED` is gone (§6.1, §6.2);
- the thread could not name a removed assignee or a removed image. Fixed: `assigneeNames` and
  `fileId` columns, and one `returned` row per person (§6.2);
- an unknown program had no refusal. Fixed: `IT_EMPLOYEE_TASK_PROGRAM_UNKNOWN` (§7.1);
- `canOpen` on every read, and the refresh on every notification. Dropped (§7.1, §7.4);
- three specs the plan did not list (the event catalog's, the org-catalog references', the board
  scroll's). Fixed in §11;
- the icon was already worn by another IT row. Fixed: `briefcase`;
- the integration cases now give a status and code each, and the fixtures are described (§11).

**Contested:**
- **Lifting compliance's `PeoplePicker` into a shared component** (round 1). Not acted on: that
  picker is itself a per-module copy over its module's own endpoint, and lifting it would change
  compliance.
- **"A per-user room exists, so polling is unjustified"** (round 2). Not acted on: the personal
  room carries notifications only. Signalling task changes through it would be a new kind of
  message on the platform's socket, to save at most 30 seconds.

**Accepted, recorded without change:**
- what platform administrators' file keys can still do to an image through the platform's own
  routes (§7.3);
- the search is unindexed (§9);
- §5.4 and §7.2–§7.4 keep implementation detail, as the vehicle-checks design does.

**Declined (Nits only):** none recorded; the Nits not named above were fixed in the text.

**Open:** none. The defaults in §1.3 went to the owner with this design. The build proceeds on
them, and any he overturns changes this document and the code.

**The built code (§11 Step 5), 2026-12-07.** A fresh-context review of the built code read it for
web, API and test correctness and for the repository's conventions; every finding then went to two
reviewers told to refute it. 15 were confirmed, 2 were split and 8 were refuted against the code and
this document. The 17 were fixed, each with a test that fails without its fix, and the full gate
was run again. A second review of that fix diff confirmed 8 more, fixed the same way. The fixes
that change behaviour, and where this document now says so:
- a stale edit rebases the form on the fresh task instead of keeping every field as typed, which
  would have undone another manager's change (§5.4);
- a failed background read keeps the board, the task and its thread on screen; a 404 or 403 on the
  task is final and stops the polling (§7.4);
- a failed image read is read again on a backoff, and a click reads it again (§7.3, §9);
- a redrawn image lies on white (§7.3);
- a paste of real text beside an image into a text field adds no image; a browser's «Copy image»
  still adds one (§3.5);
- a file let go outside a drop zone does nothing while a form or the comment box is open (§3.5);
- the comment box takes nothing new while a comment or its images are on their way, sends exactly
  its own images, and lets typing go on while a pick is prepared (§3.5);
- the board search is cut to 100 characters, never refused (§7.4);
- the `IT_EMPLOYEE_TASK_NOT_UPLOADER` message gives the real rule: who adds images, within 30
  minutes, and who removes them before and after closing (§7.1);
- no notice reaches a recipient who can no longer open the task, read in one query (§7.5).

The other fixes were to tests only: the HR-only confinement's all-HR system role has its own
fixture again, since self-service now carries an IT key; and the «المسندة إليّ» view and the empty
picker at `own` now have tests that fail without their rule.

A third review, of the second round's fixes, confirmed 4 more, fixed the same way:
- a search of blanks only made the box and the address differ, and the page pushed the address
  again every 300 ms; the address now keeps exactly what was typed (§7.4);
- a paste while a pick was prepared fell to the field's own paste, typing an image's address into
  the comment; only a comment on its way now holds images back (§3.5);
- a spreadsheet cell holding only a link was taken as a browser's «Copy image»; a lone link counts
  as an image's address only when the markup shows no words (§3.5);
- a lost task was still read again on reconnecting, repeating the error, and a 502 then brought it
  back on screen; it is no longer read on reconnecting, only a read that answers brings it back, and
  a lost thread asks for the task at once (§7.4).

A fourth review, of those fixes, confirmed 2 more, fixed the same way:
- the loss was kept by the open page alone, so a page opened again on the task after a 502 drew
  the stale task; the loss now lives with the query (`keepTaskLoss`, §7.4);
- with images taken while a pick is prepared, a paste in the moment before React drew a settled
  pick could slip a seventh image past the cap of six; the count the cap reads now follows every
  change at once (§3.5).

**The browser check (§11 Step 5), 2026-12-07,** on a local stack with a manager and two employees,
in Arabic and English, light and dark, at 1440 px and 390 px. Every flow of Step 5 passed: a task
created with two pasted screenshots; each step by button and by drag, and the refused drops; return,
finish again and confirm; a comment with images, an image removed, the full-size view; the
30-second refresh between two users; the stacked columns on a phone; and each fix above (the
search, a paste while a pick is prepared, the paste rules, the lost task, the stale edit). It found
six problems, all fixed with a test that fails without the fix:
- the page scrolled sideways once the board had cards: a card's screen-reader text, placed
  absolutely, escaped the board's own scroll; the card now holds it (§3.2);
- an image taken off the list while the others went up was uploaded all the same; images on their
  way are no longer offered for removal (§3.5);
- a note in the other language reordered the thread line around it; the note is isolated;
- the full-size view was taller than the dialog's body; it now fits;
- a lost task was said twice, by the page and by the global error toast; a query may now tell the
  global handler which failures its page shows (`meta.pageShows`), and the task's reads do;
- the program search box had no accessible name (older than this feature: the picker passed
  `aria-label` where the search box takes `ariaLabel`).

Left as they are: a change of search adds one history entry, as every filter does; and at 1440 px
beside the sidebar the sixth column is reached by the board's own sideways scroll (§3.2).

A fifth review, of the fourth round's fixes, confirmed 3 more, fixed the same way:
- the thread kept a loss too, so a reader added back to a task could find its thread frozen after
  one failed read; only the task's read keeps a loss now, and a lost thread is read again once the
  task answers (§7.4);
- a task never shown lost its loss to TanStack, which clears a query's error when a read starts on
  a query holding no answer; the loss is now kept beside the query instead of in its state (§7.4);
- a render could put back a list of images it had not caught up with, reopening the cap's race;
  the list now has one source, written by every change (§3.5).

A sixth review, of the browser check's fixes and the fifth round's, confirmed 3 more, fixed the same
way:
- on the task page, an image taken off the post's list while the rest of its pick was still being
  drawn was uploaded all the same; a send now takes only the images still in the box, the post's
  sends share one lock that only the last to end releases, and its Retry waits for a pick (§3.5);
- a lost thread was read again only if one task read answered, so after a blip it stayed frozen;
  the thread now keeps polling, its loss left to the task's read (§7.4);
- a task read cancelled for a newer one could still write the loss when it settled, late; only the
  query's latest read writes it now (§7.4).

A seventh review, of those fixes, found nothing. A second browser check then ran on the result
(c15b65e2): the page never scrolls sideways, with 17 cards over the six columns; notes in either
language keep their place; the full-size view fits at 1440 × 1000 and 1280 × 720; a lost task is said
once, with no toast and no further read; a reader added back sees the task and new comments within
about 30 seconds; the program search box has its name; and the whole story, created to confirmed,
ran clean. It found two small things, both fixed with a test that fails without the fix:
- after Send, the comment box still offered its images' removal for one frame, until the
  mutation's pending state reached React (the images sent stayed right); the box now locks at the
  press itself (§3.5);
- a reader added back saw «هذه المهمة لم تعد متاحة لك» for a moment before the task, while the
  cached loss was read again; the page now waits for that answer (§7.4).

## 13. After go-live: IT staff only, photos and first names, zoom (2026-12-08)

The page went live on 2026-12-07 (PR #870). The next day the owner asked for three changes:

1. «عايز بس اسماء اللى فى إدارة تكنولوجيا المعلومات هى اللى تظهر للى ممكن يتم إسناد إليهم المهام»
2. «الصور فى التعليقات عايز إمكانية إنى أنعمل عليها Zoom»
3. «كمان عايز صور الناس تظهر فى أيقونات اسمائهم وبجانبهم أول اسم»

This section is the design for all three. Where it differs from an earlier section, this one wins,
and the earlier section points here.

### 13.1 Only IT staff can be given a task

- **Who counts as IT staff.** A current employee (HR status not `exited`) of one of the departments
  chosen in IT's existing setting `it.technicianDepartmentIds` (the card «فنيو الدعم الفني», "Help
  desk technicians", on IT's help-desk settings page `/it/helpdesk-settings`). The help desk's technician picker and its ticket-assign
  guard already read this list (`apps/api/src/modules/it/people/people.service.ts`,
  `technicians` and `assertAssignableTechnician`). It is one fact about the company — who works in
  IT — so the employee tasks read the same list, not a second one. Membership is the HR employee
  record's department, read as the ticket guard reads it, not the login's own placement.
  - In production on 2026-12-08 the list is still empty. The departments named «تكنولوجيا المعلومات»
    (one per branch, six, all linked to one catalog entry) are chosen there by an administrator; until
    then nobody can be given a task.
- **The assignee check (§5.2) gains a step** between step 4 (an active employee login) and step 5
  (holds the view key): the person is IT staff, else 422 `IT_EMPLOYEE_TASK_NOT_IT_STAFF`. With the
  list empty, nobody is IT staff, and every new assignee is refused with the same code. The refusal
  names each person refused in its `details` (`field: 'assigneeUserIds'`, the user id as
  `message`), and the dialog says who, under a short title: a department can be unticked between
  the pick and the press.
- **It checks the people being added**, at create and at an edit's additions. People already on a
  task stay on it, and an edit that keeps them is not refused (seven tasks existed on 2026-12-08).
- **The assigner's reach does not change** (§5.2): the picker still offers only people the
  assign key covers. A department-scoped manager of an IT department sees that department's staff; a
  branch manager sees the IT staff of their branch.
- **The picker** (`GET /people`) answers `{ configured, items, meta }`
  (`ItEmployeeTaskPeoplePageDto`): only IT staff, inside the reach, as before otherwise.
  `configured: false` when the list is empty, with no items; the dialog then says
  «لم تُحدَّد إدارات تقنية المعلومات بعد — تُختار من «فنيو الدعم الفني» في إعدادات الدعم الفني.», with
  a link to `/it/helpdesk-settings` for a reader who can choose them there: the page asks
  `itSlaPolicy.manage`, and its card `setting.edit`, so the link needs both. Anyone else reads
  «اطلب من مسؤول النظام اختيارها.». The message and the `NOT_IT_STAFF` text name the card as the page
  shows it, in both languages. The picker still asks nothing until something is typed (§7.4), so
  the message shows after the first search.
  - A «no department chosen» answer is never kept fresh, and saving the card asks every search
    again, so the picker finds the IT staff at once after the save (a list of people is kept 30
    seconds, as before). The card's hint and the picker's hint say the list is IT staff for tasks
    too.

### 13.2 Photos and first names

- **Where.** Every person's round icon on this page shows their HR employee photo when they have one,
  and their initials otherwise, as before:
  - the board cards' assignee row, where each icon now has the person's **first name** beside it:
    up to three people, then «+N»;
  - the task page's assignee panel (the photo replaces the initials; the full name stays beside it),
    and the post author's icon;
  - the thread's comment icons;
  - the people picker's rows.
- **The first name** is the first word of the name in the reader's language, kept whole when it is
  compound (`firstNameOf`, `apps/web/src/modules/it/lib/employee-tasks.ts`):
  - «عبد» or «أبو» takes the next word: «عبد الله», «أبو بكر»; "Abdel Rahman", "Abd El Rahman";
  - a second word «الدين», «الله» or «الإسلام» joins the first: «نور الدين», «جاد الله», «سيف الإسلام»;
    in Latin letters only with its article ("Nour Eldin", "Salah El Din", "Seif El Islam") or
    "Allah"/"Ullah" — a bare "Islam" or "Eslam" is a father's name: "Ahmed Islam" is "Ahmed";
  - a Latin name that opens with its article as a word takes the next word: "El Sayed", "Al Amir".
  - Only the first words are read: «محمد عبد الله» and «محمد السيد» are «محمد».
- **The route.** `GET /api/v1/it/employee-tasks/people/:userId/photo` (view or assign) answers the
  image bytes when the caller may see that person on this page:
  - the person created, is assigned to, or commented on at least one task the caller can read
    (§5.1's read rule) — the last so that a stand-in manager's and a removed assignee's comments
    show their faces too (one aggregation over `it_employee_task_events`, index
    `ix_actor_type_subject`, asked only when the first check finds nothing); or
  - the caller holds the assign key and the person is one the picker would offer them (§13.1).

  Anything else answers 404, never 403, so the route discloses nothing. A person the caller may see
  who has no photo answers 204 (no body): it tells the caller nothing the page does not show, and a
  page of faces without photos fills no browser console with failed requests. The answer carries
  `Cache-Control: private, no-store`, as HR's own photo route: it depends
  on who asks, and a browser's cache is keyed by the URL alone, so a stored answer would be shown
  to the next account on a shared computer. The page keeps its own copy per session instead.
- **Where the photo comes from.** HR keeps employee photos. IT reads one through a new platform seam,
  `registerEmployeePhotoReader` in `apps/api/src/platform/directory`, which HR registers in
  `apps/api/src/modules/hr/directory-seams.ts` from its own photo store. IT never imports HR.
- **In the browser.** One object URL per person for the whole session (requests for the same person
  share one read), revoked at sign-out. A 204 or a 404 is remembered as «no photo» for the session. A failed
  read (a 5xx, a dropped connection) shows the initials and is tried once more on the next page
  view.

### 13.3 Zoom in the full-size view

- The full-size view of an image (post and comment images alike, `EmployeeTaskImages`) gains zoom,
  from 100% (the whole image fitted) up to 800%:
  - buttons «تكبير», «تصغير» and «ملاءمة الشاشة», with the current percentage between them;
  - the mouse wheel zooms around the pointer;
  - when zoomed in, the image is dragged to move it;
  - a double click or double tap toggles 200% at that point, and back;
  - on a touch screen, two fingers pinch to zoom and move;
  - the keyboard: `+` and `−` zoom, `0` fits, and the arrow keys move.
- The image never leaves the view entirely. Opening another image starts at 100%. At 100% the image
  is fitted and never moved, and less than half a pixel of room (measured sizes rounding apart) is
  no room, so «ملاءمة الشاشة» turns off again on a phone.

### 13.4 Review of the build (2026-12-08)

Three fresh-context review lenses (API, web, conformance to this section) read the built change;
each finding went to two skeptics told to refute it. Four were confirmed and one more was split
one to one. All five are fixed, each with a test that was run with its fix taken out and seen to
fail:

- **A commenter's face.** A stand-in manager, or an assignee removed later, who commented on a task
  showed initials, because the photo route knew only creators and current assignees. The route now
  also answers for a person who commented on a task the caller can read (§13.2).
- **The browser's own cache.** `max-age=3600` with no `Vary` let a browser hand one account's photo
  answers to the next account on the same computer. The route now sends `private, no-store`.
- **First names in Latin letters.** "El Sayed" showed as "El", and a father named Islam was joined
  to the first name ("Ahmed Islam"). The rule in §13.2 now covers both.
- **The settings card's name** (the split finding). The Arabic texts named «إدارات الفنيين», which no
  screen shows; they now name the card «فنيو الدعم الفني», and a test ties each text to the card's
  title in both languages.

**The browser check (2026-12-08)** ran the built change on a local stack. Arabic and English,
light and dark, 1440 px and 390 px, all passed:
- the picker, unconfigured and configured;
- IT staff only;
- faces and compound first names;
- comment icons, including a stand-in manager and a removed assignee;
- one read per person, and sign-out;
- zoom by buttons, wheel, drag, double click, keys and touch emulation.

It found seven problems. All are fixed, each with a test seen to fail without its fix:
- the picker kept «no department chosen» for 30 seconds after the save;
- the link sent a manager without `setting.edit` to a page with no card to tick;
- the toast cut the `NOT_IT_STAFF` reason short and did not say who;
- every face without a photo logged a failed request (now 204);
- «ملاءمة الشاشة» stayed on at 100% on a phone;
- two hints still described tickets only;
- the API's English message used the old card name.

**The second browser check and review (2026-12-08)** confirmed all seven fixes and found no
regression. A fresh review of the fix commit found three more, all fixed with tests seen to fail
without them:
- a save that met no answer once it had left was titled «لم تُحفَظ المهمة», though it may have been
  made. ADR-044 decision 2 forbids saying that. It is now a warning under «لم يصل رد الخادم», and the
  board is read again;
- nothing pinned that a person the reader may not see, with no photo, is still 404 (the visibility
  check before the photo read);
- the 204 test leaned on the test before it.

The card's empty-state line now says that no task can be given either.

## 14. The creator may give a task to themselves (2026-12-14)

The owner, a week after go-live: «فى شاشة it/employee-tasks اللى بيعمل تاسك مينفعش يحدد نفسه انا عاوز
عادى ينفع». This section changes decision 5 of §1.3 for the creator only; where it differs from an
earlier section, this one wins.

- **Choosing.** The person who gives a task may be one of its assignees, at create or by an edit,
  alone or with others. They pass the same checks as anyone else: within their own reach (from
  `section` up a key reaches the holder's own placement, unless it is held for, or narrowed to,
  other units only; `own` still gives no task at all), an active employee login, IT staff (§13.1),
  and the view key. A creator who is not IT staff is refused for themselves with 422
  `IT_EMPLOYEE_TASK_NOT_IT_STAFF`, which names them.
- **Only the creator.** Another manager who edits the task — a stand-in (§1.3 item 4) — may add the
  creator, but never themselves: 422 `IT_EMPLOYEE_TASK_SELF_ASSIGN` («لا يضيف نفسه إلى المهمة إلا من
  أسندها»), now raised only for this. Once on the task they would no longer manage it, and so could
  neither take themselves off nor confirm it — the case decision 4 exists for. The edit dialog does
  not offer them to themselves.
- **The picker** lists the caller among the IT staff it reaches, marked «أنت» / "You" in the rows
  and on the chosen chips — at create, and on an edit of a task they gave.
- **Managing.** The creator manages their task even when they are one of its assignees: they report
  their own step, and once everyone has finished they confirm it or return it, as before. Otherwise
  a task the creator gave only to themselves could be confirmed by nobody but a stand-in. Any other
  assignee still never stands in as the task's manager (§5.1).
- **The board.** A creator on their own task drags it from «بانتظار التأكيد» onto «مكتملة» to confirm
  it, as a manager does; every other drop moves their own step, so «قيد التنفيذ» means «working»
  again, not a return.
- **Notices** (§7.5) never go to the person who acted, and each person gets one at most: a creator
  who assigns themselves is not told they were assigned; one who finishes last is not told that
  everyone has finished; one who returns the task to themselves is not told it was returned; and a
  comment tells a creator who is also an assignee once.

## 15. Out of self-service (2026-12-29)

The owner: «عايز أشيل دا عرض مهمات الموظفين من الخدمة الذاتية للموظفين». Since §13.1 only IT staff can be given
a task, so every other employee had an IT section in the sidebar whose one page was always empty, and no
administrator could take it away: a system role refuses edits, and the seed put the key back on every
start (§5.1, "The cost"). This section replaces §5.1's "Self-service"; where another section says every
employee login holds the view key, this one wins.

- **Who holds `itEmployeeTask.view` now,** at `own`, through the managed role `it-employee-task-member`
  («مهمات تقنية المعلومات»), whose one key it is. Of the logins whose Employee Self-Service is in force:
  - IT staff, as §13.1 counts them: they can be given a task, and step 5 of §5.2 asks for the key;
  - whoever holds `itEmployeeTask.assign`, at any scope, by a role or a delegated grant: the page and its
    row are guarded on the view key;
  - whoever is on an open task, as an assignee or its creator, until it is confirmed or cancelled. A
    task given before §13.1, or to somebody who has left IT since, is still theirs to finish.
- **Nobody gained anything.** Each of them held the same key at the same scope through self-service. That
  is why the rule starts from self-service's holders: an account confined to HR, whose self-service was
  replaced by its HR half, still has no page and cannot be given a task. An assigner whose account is not
  an employee's still needs the view key in a role, as §5.1 says.
- **Kept in step** by `employee-task-grants.ts`, HR's status-officer pattern
  (`hr/attendance/status-officers/officer-role.ts`): the whole set compared each time, one run at a time.
  It runs at boot; after a personnel action, a roster, a login linked, a change to «فنيو الدعم الفني», and
  a role or an assignment changed; and every ten minutes (`it.employeeTaskGrantsSweep`) for what no event
  tells: the assign key delegated, a grant whose window opens, closes or is renewed, a task that closed.
  So the page can be up to ten minutes late in coming or going in those cases.
  - **Set aside:** ticking the key on the IT roles by hand. It would have left the IT team without the
    page between the release and the edit, and every new hire in IT without it until somebody noticed.
  - **Set aside:** letting the page open on either key. A sidebar row asks for one.
- **The order at boot.** The grants first; the key leaves Employee Self-Service only when every grant is
  written, so nobody working on a task is without the page in between. Otherwise the role is left as it
  is until the next start. `rbacService.removeSystemRoleGrants` takes it out, records it in the role's
  history, and does nothing on later starts.
- **What an administrator can still do.** Give the view key to anybody in a role of their own, at any
  scope: the module takes back only what it gave. The managed role can be given by hand, but at `own` the
  next run takes it from whoever the rule does not name.
