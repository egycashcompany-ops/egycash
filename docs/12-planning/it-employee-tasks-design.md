# IT — Employee tasks («مهمات الموظفين», FR-22)

**Status:** DRAFT for review. The owner asked for the page on 2026-12-07 and answered the four
questions put to him the same day, each with the recommended answer (§1.1). The remaining choices
are adopted as defaults (§1.2) and named to him in the message that presents this design. This
document is the Design Review that the frozen IT design ([it-module-design.md](it-module-design.md),
header) requires before a new sub-feature. Its amendments to that design are listed in §8. §10
records the fresh-context review that checks it.

## 1. The owner's request and the adopted defaults

### 1.1 What the owner decided

- **The request** (2026-12-07): «عايز ازود Page جديدة فى الـ IT فيها المدير او رئيس القسم او مشرف
  كل إدارة .. يقدر يدى Tasks للأشخاص التابعين ليه .. حاجة زى Trello كدا .. والشخص يدى موقفه خلصها
  ولا لأ .. بس فى النهاية لازم المدير او المسئول يقول فعلاً هى خلصت ولا لأ .. وطبعاً بختار الموظف
  اللى بيقوم بالدور دا او اكتر من واحد — اسمها مثلاً Employee Tasks أو مهمات الموظفين — وأقدر كمان
  أحدد هو شغال على أى برنامج من البرامج المسجله على ECMS».
- **Who may give tasks to whom: by grant and data scope.** A new key, «إسناد المهام إلى الموظفين»,
  held at section scope by a section head, at department scope by a department manager, and at branch
  scope by a branch manager. Its holder gives tasks to any employee with an ECMS login inside that
  scope. Not by the employee's «المدير المباشر» field: that follows the owner's standing rule for
  authorization («الأفضل ما نعتمدش على خانة Manager الموجودة في Employee كمرجع أساسي للـauthorization.
  المرجع الأساسي يكون Department + Branch + Role/Scope + Delegated Permissions»,
  `packages/contracts/src/platform/approvals.ts`). That field is also empty for many employees.
- **"The programs registered on ECMS" are the IT software register**, «البرمجيات» at `/it/software`
  (`it_software_products`). It is the only ECMS record called «برنامج» on screen. ECMS's own modules
  are «التطبيقات» / «الوحدات», and are not what IT staff "work on".
- **One task, several assignees, each with their own status.** The assigner confirms the whole task
  once, or returns it with a note.
- **Every employee with an ECMS login sees their own tasks** without being given a role, as for
  loans and leave in self-service.

### 1.2 Defaults adopted without his answer

Each is named to the owner with the design, so he can overturn any.

1. **What a task holds:**
   - a title (required, up to 200 characters) and a description (optional, up to 4,000);
   - one to twenty assignees;
   - optionally a program and a due date;
   - a priority: low, normal (the default), high or urgent;
   - a code (`TASK-00001`) to refer to it by.
2. **An assignee's own status:**
   - «لم أبدأ» (not started), «جارٍ التنفيذ» (in progress), «أنهيتها» (done), or «متعذرة»
     (blocked).
   - «متعذرة» needs a reason; «أنهيتها» takes an optional note.
   - An assignee may change their status freely until the task is confirmed or cancelled.
3. **The board has four columns**, derived from the assignees until the assigner acts:
   - «جديدة»: nobody has started;
   - «قيد التنفيذ»: anything in between;
   - «بانتظار التأكيد»: every assignee reported «أنهيتها»;
   - «مكتملة»: confirmed by the assigner.
   - A cancelled task leaves the board. A filter shows cancelled tasks.
   - «مكتملة» shows the last 30 days; a filter shows older tasks.
4. **Who confirms («المدير أو المسئول»)** — the task's *managers*:
   - the person who created it;
   - anyone holding the assign key whose scope covers **every** assignee of the task. A department
     manager can therefore confirm a task that a section head under them gave, and stand in while
     that section head is away.
   - Managers edit, comment, cancel, confirm and return.
   - Confirming needs every assignee at «أنهيتها»: the task is in «بانتظار التأكيد». A manager who
     wants to close a task with an absent assignee first removes that assignee from it.
5. **Returning** («لم تنتهِ») needs a note. Every assignee at «أنهيتها» goes back to «جارٍ التنفيذ»,
   and the task returns to «قيد التنفيذ».
6. **Done and cancelled are final.** A confirmed task cannot be reopened; a new task is created
   instead. That keeps "confirmed" meaning confirmed. A cancelled task keeps its record and history;
   nothing is ever deleted.
7. **Drag and drop, as in Trello**, with buttons for the same moves (for the keyboard and for phones):
   - an assignee dropping their card on «قيد التنفيذ» means "I started";
   - an assignee dropping it on «بانتظار التأكيد» means "I finished";
   - a manager dropping a card from «بانتظار التأكيد» on «مكتملة» confirms it;
   - a manager dropping it back on «قيد التنفيذ» returns it, and asks for the note.
   - Any other drop is refused with a message saying why.
   - On a task with several assignees, an assignee's "I finished" may leave the card where it is.
     The toast says so, and the card's avatars show who is left.
8. **A comment thread on each task** for the assigner, the assignees and the managers, kept with the
   history of every change. Attachments are left for a second step (§7).
9. **In-app notifications** (and phone push where the person allowed it), not email:
   - a new task or a new assignee, to the people assigned;
   - "every assignee finished", to the creator;
   - returned, confirmed or cancelled, to the assignees.
   - A notification opens the task on the board.
10. **The picker offers only people who can sign in:**
    - employees of the assigner's scope who are employed and hold an active ECMS login;
    - someone without a login is listed greyed out, with «ليس لديه حساب على ECMS», as IT's
      technician picker does.

## 2. What the user sees

`/it/employee-tasks`, «مهمات الموظفين», in the IT section of the side bar, with a check-list glyph.

**The header** carries the title, the IT breadcrumb and «مهمة جديدة» (only for holders of the assign
key). Under it:
- **Three views.** The view is a convenience over the server's scope, never a permission boundary:
  - «المسندة إليّ», the default for everyone;
  - «التي أسندتها», shown only to holders of the assign key;
  - «كل المهام», shown only when the view key's scope is wider than `own`, or the caller holds the
    assign key.
- **Filters:** search in the title or the code; program; assignee (in the two manager views);
  priority; «المتأخرة فقط» (due date passed, not done); «عرض الملغاة»; «عرض المكتملة الأقدم».
  Filters stay in the URL and are remembered, as on IT's other lists.

**The board:** four columns, each with its count. On a phone the columns stack. Each card shows:
- the code and the title;
- the program as a chip, when there is one;
- the priority, when it is not «عادية»;
- the due date, in red once passed;
- the assignees as initials, each with a dot in its status colour;
- a «متعذرة» flag when any assignee is blocked;
- «بانتظار تأكيدك» when the reader can confirm it.

**A card opens a side panel** with:
- the details;
- each assignee with their status, note and time;
- the reader's own actions:
  - an assignee gets the four statuses;
  - a manager gets «تأكيد الإنجاز», «لم تنتهِ — إعادة», «تعديل» and «إلغاء المهمة»;
- the history and comments, newest last, and a comment box.

**The create and edit dialog** holds:
- the title and description;
- the assignees: a multi-select people picker, searched on the server;
- the program: a picker over the software register, also searched on the server;
- the due date (native date input) and the priority.

**Empty states** say what the reader can do: «لا توجد مهام مسندة إليك» or «لم تُسند مهام بعد — اضغط
«مهمة جديدة»».

## 3. The record

### 3.1 `it_employee_tasks`

| Field | Type | Notes |
|---|---|---|
| `code` | string | `TASK-00001`, from `nextSequenceValue('it.employeeTask')`; unique (`ux_code`) |
| `title` | string | 1–200 |
| `description` | string \| null | ≤ 4,000 |
| `priority` | `low` \| `normal` \| `high` \| `urgent` | default `normal` |
| `dueDate` | `YYYY-MM-DD` \| null | a calendar day, not an instant |
| `program` | `{ id, name, publisher }` \| null | a **snapshot** of the software product at save time, so every reader sees the name without a software grant; its id still links to the register |
| `status` | `open` \| `inProgress` \| `awaitingConfirmation` \| `done` \| `cancelled` | derived from the assignees until confirmed or cancelled (§4.2) |
| `assignees[]` | see below | 1–20, one per user |
| `createdByName` | string \| null | the creator's name at the time, for the card |
| `confirmedBy`, `confirmedByName`, `confirmedAt` | | set by confirm |
| `cancelledBy`, `cancelledAt`, `cancelReason` | | set by cancel |
| `returnCount` | number | how many times it was returned |
| `lastActivityAt` | Date | the board's sort within a column |
| base fields | | `createdBy`, `updatedBy`, `isDeleted`, timestamps, `__v` (optimistic lock) |

**One assignee:**
- `{ userId, employeeId, name: {ar, en}, branchId, departmentId, sectionId, status, note, statusAt }`.
- The placement (`branchId`, `departmentId`, `sectionId`) is copied from the employee when they are
  assigned. It is what the data scope filters on (§4.1).
- Each assignee's `status` is one of `notStarted | inProgress | done | blocked`.

**Indexes:**
- `ux_code`;
- `ix_assignee_status` (`assignees.userId`, `status`);
- `ix_creator_status` (`createdBy`, `status`);
- `ix_branch_status` (`assignees.branchId`, `status`);
- `ix_department_status` (`assignees.departmentId`, `status`);
- `ix_section_status` (`assignees.sectionId`, `status`);
- `ix_status_activity` (`status`, `lastActivityAt`).

### 3.2 `it_employee_task_events`

Built with IT's shared `buildItTimelineModel`, as tickets are. The rows are append-only.

- **Types:**
  - `created`, `edited`;
  - `assigneeAdded`, `assigneeRemoved`;
  - `statusReported`, with the assignee and the from → to status and the note;
  - `returned`, `confirmed` and `cancelled`, with the note;
  - `commented`, with the body.
- **Each row carries** the actor's user id and name at the time.

## 4. Grants and rules

### 4.1 Grants

One resource, `itEmployeeTask`, «مهمات الموظفين», on the page `it.employee-tasks`:

| Key | What it allows |
|---|---|
| `itEmployeeTask.view` | Read tasks. With `own` scope: the tasks the reader created or is assigned to. With a wider scope, also the tasks with at least one assignee in that scope. Report one's own status and comment on a task one takes part in |
| `itEmployeeTask.assign` («إسناد المهام إلى الموظفين») | Create tasks for the employees in this key's scope, and act as a manager (§1.2 item 4) on the tasks one created or whose every assignee is in this key's scope. Search the people and the programs the dialog offers |

- **Self-service:**
  - Employee Self-Service is widened with `itEmployeeTask.view` on every boot.
  - The call is `rbacService.addSystemRoleGrants('employee-self-service', …)`, the way loans and
    attendance add their self-service keys.
  - ESS is assigned at `own` scope, so every employee login sees exactly their own tasks.
  - The IT manifest gains a `seed` for this, and for the notification templates (§6.4).
- **No role holds the assign key** until an administrator gives it. Super-admin gets it by the
  registry sync. The owner hands it out: «رئيس القسم» at section scope, «مدير الإدارة» at department
  scope, «مدير الفرع» at branch scope.
- **The repository scopes on the assignees.**
  - `branchField: 'assignees.branchId'`, `departmentField: 'assignees.departmentId'`,
    `sectionField: 'assignees.sectionId'`, `hasAssignees: true`.
  - A MongoDB match on an array path is true when any element matches. So a department manager sees
    a task as soon as one of its assignees is in their department.
  - `own` matches the creator or any assignee (`createdBy` OR `assignees.userId`, the R17
    convention that no repository used until now).
- **Being a manager of a task is decided in the service, not by the list filter.**
  - Being in the list only needs one assignee in scope. Managing a task needs the creator, or
    **every** assignee covered by the assign key's scope (`keyCoversUnit` per assignee).
  - Reporting a status needs the caller to be one of the assignees.
  - Commenting needs the caller to be the creator, an assignee or a manager.

### 4.2 Status rules (pure, `employee-task-rules.ts`)

**Derived status** (while the task is not done or cancelled):
- `open` when every assignee is `notStarted`;
- `awaitingConfirmation` when every assignee is `done`;
- `inProgress` otherwise.

**An assignee's moves:**
- Any status to any other, while the task is open, in progress or awaiting confirmation.
- `blocked` needs a reason of 1–500 characters.
- Moving away from `done` while the task awaits confirmation takes the task back to `inProgress`.

**A manager's moves:**

| Action | Allowed from | Effect |
|---|---|---|
| confirm | `awaitingConfirmation` | → `done`; `confirmedBy` and `confirmedAt` are set |
| return (note 1–500) | `awaitingConfirmation` | assignees at `done` → `inProgress`; the task → `inProgress`; `returnCount` + 1 |
| cancel (reason 1–500) | `open`, `inProgress`, `awaitingConfirmation` | → `cancelled` |
| edit | not `done` or `cancelled` | added assignees start at `notStarted`; removed ones leave the task, and their history stays; the status is derived again |

**The guards:**
- A task always keeps at least one assignee.
- The same person is never added twice.
- Every new assignee must be in the assign key's scope at the time of the edit. People already on
  the task stay, even if they have moved since.

### 4.3 Concurrency

- Every write goes through one `unitOfWork`: load for update, check the rule, write with the
  version, append the event, audit.
- Two people acting at once get `StaleDocumentError` (409). The web reloads the task and says so
  («تغيّرت المهمة — أُعيد تحميلها»).
- Status reports and comments carry no version from the client. They are applied to the current
  record, and the rule is re-checked inside the transaction.

## 5. Not built here

- **Attachments.** Second step. The platform Files path and a file authorizer are ready for it.
- **Recurring tasks, checklists inside a task, time tracking.**
- **Email notifications.**
- **Tasks across companies or for external accounts.** Only employee logins can be assigned.

## 6. How it works

### 6.1 API (under `/api/v1/it/employee-tasks`)

| Route | Grant | What it does |
|---|---|---|
| `GET /` | `view` | The board: `view=mine\|assigned\|all`, `search`, `programId`, `assigneeUserId`, `priority`, `overdue`, `includeCancelled`, `olderDone`. It returns open work in full, plus the tasks confirmed in the last 30 days (or older, when asked), capped at 500 with a `truncated` flag |
| `GET /people?search=` | `assign` | Employed people in the assign key's scope, with `hasLogin`. Through `platform/directory` and the users service; IT never imports HR |
| `GET /programs?search=` | `assign` | Active software products: id, name, publisher. A task-only read, so an assigner needs no software grant |
| `GET /:id` | `view`, scoped | One task, with `abilities: { report, manage, comment }` for the reader |
| `GET /:id/events` | `view`, scoped | The history and comments |
| `POST /` | `assign` | Create |
| `PATCH /:id` | `assign` + manager | Edit, with `version` |
| `POST /:id/status` | `view` + assignee | Report one's own status: `{ status, note? }` |
| `POST /:id/confirm` | `assign` + manager | Confirm (optional note) |
| `POST /:id/return` | `assign` + manager | Return (note) |
| `POST /:id/cancel` | `assign` + manager | Cancel (reason) |
| `POST /:id/comments` | `view` + participant | Comment (1–2,000) |

New error codes (422):
- `IT_EMPLOYEE_TASK_NOT_ASSIGNEE`;
- `IT_EMPLOYEE_TASK_NOT_MANAGER`;
- `IT_EMPLOYEE_TASK_CLOSED` (done or cancelled);
- `IT_EMPLOYEE_TASK_NOT_AWAITING` (confirm or return before everyone finished);
- `IT_EMPLOYEE_TASK_OUT_OF_SCOPE` (an assignee outside the assign key's scope);
- `IT_EMPLOYEE_TASK_NO_LOGIN`.

### 6.2 Contracts (`packages/contracts/src/modules/it.ts`, a new section)

- **Vocabularies:** `IT_EMPLOYEE_TASK_STATUSES`, `IT_EMPLOYEE_TASK_ASSIGNEE_STATUSES`,
  `IT_EMPLOYEE_TASK_PRIORITIES`, `IT_EMPLOYEE_TASK_EVENT_TYPES`.
- **Limits:** `…_TITLE_MAX`, `…_DESCRIPTION_MAX`, `…_ASSIGNEES_MAX`, `…_NOTE_MAX`, `…_COMMENT_MAX`,
  `…_DONE_DAYS` (30).
- **The derived-status rule** is shared by the API and the web, so the card moves before the server
  answers.
- **Zod schemas** for every body and query, `.strict()`. Edits carry `version`.
- **DTOs:** `ItEmployeeTaskDto`, `ItEmployeeTaskAssigneeDto`, `ItEmployeeTaskEventDto`,
  `ItEmployeeTaskPersonDto` and `ItEmployeeTaskProgramDto`.

### 6.3 Web

- **API layer:** `api/employee-tasks-api.ts`, one self-contained file in the fingerprint precedent.
- **Pure rules** in `lib/employee-tasks.ts`, with a spec:
  - columns, who may do what, and what a drop means;
  - the drag payload, following the hardened native drag of `operations/lib/crew-drag.ts`: a custom
    MIME type plus `text/plain`.
- **Components:**
  - `pages/EmployeeTasksPage.tsx`;
  - `EmployeeTaskCard`, `EmployeeTaskPanel` (SideLayer), `EmployeeTaskDialog`;
  - `TaskPeoplePicker` (multi-select);
  - `TaskProgramPicker`;
  - `EmployeeTaskStatusBadge`, with a spec in both locales.
- **Wiring:** routes, nav row, IT home chip, the realtime invalidation map, i18n (en + ar,
  formal), and the census specs (routes, board scroll, remembered filters, i18n vocabularies,
  API contract).
- **Refresh:**
  - Own-scope readers join no realtime room, so the board refetches every 30 seconds and on focus.
  - Readers with a wider grant also get the audit-driven signal.

### 6.4 Notifications

- **Templates,** ensured by the new IT seed:
  - `it.employeeTask.assigned`;
  - `it.employeeTask.awaitingConfirmation`;
  - `it.employeeTask.returned`;
  - `it.employeeTask.confirmed`;
  - `it.employeeTask.cancelled`.
- Category `workflow`, channels in-app and push.
- **How they are sent:** after the commit, swallowing errors, as `purchase-request-notices.ts` does.
  A failed notice never undoes the act.
- **Where they open:** `ENTITY_ROUTES['it/employeeTask']` → `/it/employee-tasks?task=<id>`, which
  opens the panel on that task.

## 7. Risks and limits

- **A section head's scope is their home section only** (RBAC: multi-section grants are not
  supported). A supervisor of two sections needs department scope or a delegation.
- **The data scope reaches a task through any one assignee.** A department manager sees a task that
  mixes their people and another department's. They can read it but cannot manage it unless every
  assignee is theirs.
- **Placement is copied at assignment.** An employee transferred later still shows under the old
  unit on that task. Their own `own` view is unaffected.
- **Own-scope readers are not live.** They refresh every 30 seconds and on focus.
- **The board cap is 500 open tasks per view.** Beyond that it shows `truncated` and asks to filter.
- **Every employee gets the IT side-bar section** with this one page, because ESS now holds
  `itEmployeeTask.view`.

## 8. Amendments to the frozen IT design

- §0 scope: adds employee tasks (FR-22).
- §2: a new §2.13, «مهمات الموظفين».
- §5: FR-22.
- §7: the screen-permission row for `/it/employee-tasks`.
- §11/§12: the two collections; the board, people and program reads, with search.
- §17: a review-trail entry.

## 9. Delivery plan (one branch, one PR)

1. **Contracts:** vocabularies, limits, schemas, DTOs, errors; a spec.
2. **API:**
   - the model, events model, repository, rules (+ spec), service, controller, routes;
   - people and program reads; notifications;
   - manifest (keys, page, route, collections, seed);
   - realtime topic; seed-navigation row; counts in the registry and seed specs;
   - an integration spec covering:
     - scope (section, department, own);
     - managers and confirmation by a covering key;
     - the status flow and every refusal;
     - the ESS widening;
     - notifications sent.
3. **Web:**
   - the API file, lib + spec, components, page, routes and nav;
   - i18n;
   - census specs and a screen spec in both locales.
4. **Checks and handover:**
   - the full checks;
   - a browser check in Arabic and English, light and dark, phone width;
   - an adversarial review;
   - the PR, shown to the owner before merging.

## 10. Review

To be recorded after the fresh-context review.
