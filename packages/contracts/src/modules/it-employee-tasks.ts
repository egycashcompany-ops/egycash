// IT › Employee tasks («مهمات الموظفين», FR-23) — docs/12-planning/it-employee-tasks-design.md.
//
// The owner, 2026-12-07: «عايز ازود Page جديدة فى الـ IT فيها المدير او رئيس القسم او مشرف كل إدارة ..
// يقدر يدى Tasks للأشخاص التابعين ليه .. حاجة زى Trello كدا .. والشخص يدى موقفه خلصها ولا لأ .. بس فى
// النهاية لازم المدير او المسئول يقول فعلاً هى خلصت ولا لأ», and the same day: «وعايز الـ Task تبقى شبه
// Post كدا وتحتها Comments ويقدر يرفع Screen shots وهكذا — وكل Task يبقى فيها خطوات مثلاً استلمت
// التاسك .. شغال عليها .. مؤجله .. منتهيه».
//
// ONE TASK, SEVERAL ASSIGNEES, EACH ON THEIR OWN STEP. The task's status — its board column — is
// DERIVED from the steps (`deriveItEmployeeTaskStatus`, the only copy, used by the API and the web)
// until a manager confirms or cancels it; both of those are final. A manager is the creator, or a
// holder of the assign key at the creator's level or wider that covers every assignee — and never
// an assignee of that same task, so nobody accepts their own work.
import { z } from 'zod';
import {
  integer,
  utf16Max,
  utf16Min,
  zod3CoercedNumber,
  zod3Number,
} from '../common/zod-compat.js';
import { isYmd } from '../common/cairo-date.js';
import { booleanQuery, objectId, type PageMeta } from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';

// ── Permissions (declared in apps/api/src/modules/it/it.module.ts) ───────────────────────────

/** Open one's own tasks (IT staff, and whoever is on an open one); above `own`, read a wider scope. */
export const IT_EMPLOYEE_TASK_VIEW = 'itEmployeeTask.view';
/** Give tasks to the employees this key covers, and manage them (design §5). */
export const IT_EMPLOYEE_TASK_ASSIGN = 'itEmployeeTask.assign';

// ── Vocabulary ──────────────────────────────────────────────────────────────────────────────

/** A task's status, which is also its board column (design §2.2). The last two are final. */
export const IT_EMPLOYEE_TASK_STATUSES = [
  'new',
  'received',
  'inProgress',
  'postponed',
  'awaitingConfirmation',
  'confirmed',
  'cancelled',
] as const;
export type ItEmployeeTaskStatus = (typeof IT_EMPLOYEE_TASK_STATUSES)[number];

/** The statuses a task can have while it is still open — every one but the final two. */
export type ItEmployeeTaskOpenStatus = Exclude<ItEmployeeTaskStatus, 'confirmed' | 'cancelled'>;

/** Confirmed or cancelled: read-only from then on (design §1.3 item 13). */
export const IT_EMPLOYEE_TASK_CLOSED_STATUSES = ['confirmed', 'cancelled'] as const;

export const isItEmployeeTaskClosed = (status: ItEmployeeTaskStatus): boolean =>
  status === 'confirmed' || status === 'cancelled';

/**
 * One assignee's step. `pending` is where everyone starts and nobody returns to; the other four
 * are the owner's «استلمت التاسك .. شغال عليها .. مؤجله .. منتهيه».
 */
export const IT_EMPLOYEE_TASK_STEPS = [
  'pending',
  'received',
  'working',
  'postponed',
  'finished',
] as const;
export type ItEmployeeTaskStep = (typeof IT_EMPLOYEE_TASK_STEPS)[number];

/** The steps an assignee can report — every one but the starting `pending`. */
export const IT_EMPLOYEE_TASK_REPORTABLE_STEPS = [
  'received',
  'working',
  'postponed',
  'finished',
] as const;
export type ItEmployeeTaskReportableStep = (typeof IT_EMPLOYEE_TASK_REPORTABLE_STEPS)[number];

/** «المسندة إليّ» / «التي أسندتها» / «كل المهام» — a narrowing of what the server allows, never a boundary. */
export const IT_EMPLOYEE_TASK_VIEWS = ['assignedToMe', 'createdByMe', 'all'] as const;
export type ItEmployeeTaskView = (typeof IT_EMPLOYEE_TASK_VIEWS)[number];

/** The thread's row types: history and conversation in one stream, as a ticket's is. */
export const IT_EMPLOYEE_TASK_EVENT_TYPES = [
  'created',
  'edited',
  'assigneeAdded',
  'assigneeRemoved',
  'stepReported',
  'returned',
  'confirmed',
  'cancelled',
  'commented',
  'imageRemoved',
] as const;
export type ItEmployeeTaskEventType = (typeof IT_EMPLOYEE_TASK_EVENT_TYPES)[number];

/** The assign key's scope at creation — the level a stand-in manager must reach (design §5.2). */
export const IT_EMPLOYEE_TASK_CREATOR_SCOPES = [
  'section',
  'department',
  'branch',
  'organization',
] as const;
export type ItEmployeeTaskCreatorScope = (typeof IT_EMPLOYEE_TASK_CREATOR_SCOPES)[number];

// ── Limits ──────────────────────────────────────────────────────────────────────────────────

export const IT_EMPLOYEE_TASK_TITLE_MAX = 200;
export const IT_EMPLOYEE_TASK_DESCRIPTION_MAX = 4000;
export const IT_EMPLOYEE_TASK_ASSIGNEES_MAX = 20;
export const IT_EMPLOYEE_TASK_NOTE_MAX = 500;
export const IT_EMPLOYEE_TASK_COMMENT_MAX = 2000;
/** Images on the post itself. */
export const IT_EMPLOYEE_TASK_POST_IMAGES_MAX = 10;
/** Images on one comment. */
export const IT_EMPLOYEE_TASK_COMMENT_IMAGES_MAX = 6;
/** How long after posting the post or a comment its own author may still add images to it. */
export const IT_EMPLOYEE_TASK_UPLOAD_WINDOW_MINUTES = 30;
/** «مكتملة» holds the tasks confirmed in the last this-many Cairo days; a search reaches older. */
export const IT_EMPLOYEE_TASK_DONE_DAYS = 30;
/** The most cards one board read returns; past it the answer says `truncated`. */
export const IT_EMPLOYEE_TASK_BOARD_MAX = 500;
/** The shortest search the board runs. */
export const IT_EMPLOYEE_TASK_SEARCH_MIN = 2;
/** The longest search the board takes; the web cuts a longer one to this. */
export const IT_EMPLOYEE_TASK_SEARCH_MAX = 100;
export const IT_EMPLOYEE_TASK_PEOPLE_PAGE_MAX = 20;
export const IT_EMPLOYEE_TASK_THREAD_PAGE_MAX = 100;

/** The images' file category (ensured on first use) and what it accepts. */
export const IT_EMPLOYEE_TASK_IMAGE_FILE_CATEGORY = 'it-employee-task-images';
export const IT_EMPLOYEE_TASK_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const IT_EMPLOYEE_TASK_IMAGE_MAX_MB = 10;

// ── The derived status (design §2.2) ────────────────────────────────────────────────────────

/**
 * A task's status from its assignees' steps, while it is not confirmed or cancelled. The first
 * case that holds wins — so a task where one person finished and another postponed shows as
 * postponed: it is waiting on someone. An empty list (never stored: a task keeps one assignee)
 * reads as `new`.
 */
export const deriveItEmployeeTaskStatus = (
  steps: readonly ItEmployeeTaskStep[],
): ItEmployeeTaskOpenStatus => {
  if (steps.length > 0 && steps.every((step) => step === 'finished')) return 'awaitingConfirmation';
  if (steps.includes('working')) return 'inProgress';
  if (steps.includes('postponed')) return 'postponed';
  if (steps.includes('finished')) return 'inProgress';
  if (steps.includes('received')) return 'received';
  return 'new';
};

// ── Request schemas ─────────────────────────────────────────────────────────────────────────

/** 'YYYY-MM-DD' that is a real calendar day — refuses 2026-02-30. */
const ymd = () => z.string().refine(isYmd, 'Expected a calendar day, YYYY-MM-DD');

const title = () => z.string().trim().min(1).check(utf16Max(IT_EMPLOYEE_TASK_TITLE_MAX));
/** Trimmed; an empty description is stored as null. */
const description = () =>
  z.string().trim().check(utf16Max(IT_EMPLOYEE_TASK_DESCRIPTION_MAX)).nullable();
const assigneeUserIds = () =>
  z
    .array(objectId())
    .min(1)
    .max(IT_EMPLOYEE_TASK_ASSIGNEES_MAX)
    .refine((ids) => new Set(ids).size === ids.length, 'The same person is listed twice');
const requiredNote = () => z.string().trim().min(1).check(utf16Max(IT_EMPLOYEE_TASK_NOTE_MAX));
const optionalNote = () => z.string().trim().check(utf16Max(IT_EMPLOYEE_TASK_NOTE_MAX)).optional();

export const CreateItEmployeeTaskSchema = z
  .object({
    /** Made once per create form, so a double tap creates one task. */
    clientRequestId: z.string().guid(),
    title: title(),
    description: description().default(null),
    assigneeUserIds: assigneeUserIds(),
    programId: objectId().nullable().default(null),
    dueDate: ymd().nullable().default(null),
  })
  .strict();
export type CreateItEmployeeTask = z.infer<typeof CreateItEmployeeTaskSchema>;

/** `assigneeUserIds`, when sent, is the WHOLE new list: the server works out who joined and who left. */
export const UpdateItEmployeeTaskSchema = z
  .object({
    version: zod3Number().check(integer()).min(0),
    title: title().optional(),
    description: description().optional(),
    assigneeUserIds: assigneeUserIds().optional(),
    programId: objectId().nullable().optional(),
    dueDate: ymd().nullable().optional(),
  })
  .strict();
export type UpdateItEmployeeTask = z.infer<typeof UpdateItEmployeeTaskSchema>;

/** `postponed` needs a note — checked by the service (`IT_EMPLOYEE_TASK_NOTE_REQUIRED`). */
export const ReportItEmployeeTaskStepSchema = z
  .object({
    step: z.enum(IT_EMPLOYEE_TASK_REPORTABLE_STEPS),
    note: optionalNote(),
  })
  .strict();
export type ReportItEmployeeTaskStep = z.infer<typeof ReportItEmployeeTaskStepSchema>;

export const ConfirmItEmployeeTaskSchema = z.object({ note: optionalNote() }).strict();
export type ConfirmItEmployeeTask = z.infer<typeof ConfirmItEmployeeTaskSchema>;

/** `assigneeUserIds` absent: every finished assignee goes back. */
export const ReturnItEmployeeTaskSchema = z
  .object({
    note: requiredNote(),
    assigneeUserIds: z.array(objectId()).min(1).max(IT_EMPLOYEE_TASK_ASSIGNEES_MAX).optional(),
  })
  .strict();
export type ReturnItEmployeeTask = z.infer<typeof ReturnItEmployeeTaskSchema>;

export const CancelItEmployeeTaskSchema = z.object({ note: requiredNote() }).strict();
export type CancelItEmployeeTask = z.infer<typeof CancelItEmployeeTaskSchema>;

/**
 * A comment always has text, so one whose images all fail to arrive is never left empty. The same
 * author's repeated `clientRequestId` is the same comment.
 */
export const CreateItEmployeeTaskCommentSchema = z
  .object({
    clientRequestId: z.string().guid(),
    body: z.string().trim().min(1).check(utf16Max(IT_EMPLOYEE_TASK_COMMENT_MAX)),
  })
  .strict();
export type CreateItEmployeeTaskComment = z.infer<typeof CreateItEmployeeTaskCommentSchema>;

/** The multipart fields beside `file` on an image upload. No `commentId`: the post's image. */
export const ItEmployeeTaskImageFieldsSchema = z
  .object({
    clientFileId: z.string().guid(),
    commentId: objectId().optional(),
  })
  .strict();
export type ItEmployeeTaskImageFields = z.infer<typeof ItEmployeeTaskImageFieldsSchema>;

export const ItEmployeeTaskIdParamSchema = z.object({ id: objectId() }).strict();
export const ItEmployeeTaskFileParamSchema = z
  .object({ id: objectId(), fileId: objectId() })
  .strict();
/** A person's photo (`GET /people/:userId/photo`, design §13.2): the login's id. */
export const ItEmployeeTaskPersonParamSchema = z.object({ userId: objectId() }).strict();

export const ListItEmployeeTasksQuerySchema = z
  .object({
    view: z.enum(IT_EMPLOYEE_TASK_VIEWS).optional(),
    search: z
      .string()
      .trim()
      .check(utf16Min(IT_EMPLOYEE_TASK_SEARCH_MIN))
      .check(utf16Max(IT_EMPLOYEE_TASK_SEARCH_MAX))
      .optional(),
    programId: objectId().optional(),
    assigneeUserId: objectId().optional(),
    includeCancelled: booleanQuery().optional(),
  })
  .strict();
export type ListItEmployeeTasksQuery = z.infer<typeof ListItEmployeeTasksQuerySchema>;

export const ListItEmployeeTaskPeopleQuerySchema = z
  .object({
    search: z.string().trim().check(utf16Max(100)).optional(),
    page: zod3CoercedNumber().check(integer()).min(1).default(1),
    pageSize: zod3CoercedNumber()
      .check(integer())
      .min(1)
      .max(IT_EMPLOYEE_TASK_PEOPLE_PAGE_MAX)
      .default(20),
  })
  .strict();
export type ListItEmployeeTaskPeopleQuery = z.infer<typeof ListItEmployeeTaskPeopleQuerySchema>;

export const ListItEmployeeTaskThreadQuerySchema = z
  .object({
    page: zod3CoercedNumber().check(integer()).min(1).default(1),
    pageSize: zod3CoercedNumber()
      .check(integer())
      .min(1)
      .max(IT_EMPLOYEE_TASK_THREAD_PAGE_MAX)
      .default(100),
  })
  .strict();
export type ListItEmployeeTaskThreadQuery = z.infer<typeof ListItEmployeeTaskThreadQuerySchema>;

// ── Answers ─────────────────────────────────────────────────────────────────────────────────

/**
 * What the reader may do on this task — worked out by the server, which holds the reach data. The
 * web reads these and never works out coverage itself.
 */
export interface ItEmployeeTaskAbilitiesDto {
  /** An assignee: report one's own step. */
  report: boolean;
  /** A manager: edit, confirm, return, cancel, remove any image. */
  manage: boolean;
  /** A participant on an open task: comment and add images to one's own comments. */
  comment: boolean;
  /** A manager, and every assignee finished. */
  confirm: boolean;
  /** The creator, within the upload window: add images to the post. */
  addPostImages: boolean;
}

export interface ItEmployeeTaskPersonRefDto {
  userId: string;
  name: LocalizedString;
}

export interface ItEmployeeTaskCardAssigneeDto extends ItEmployeeTaskPersonRefDto {
  step: ItEmployeeTaskStep;
}

/** One card on the board: slim — no description, assignees as name and step. */
export interface ItEmployeeTaskCardDto {
  id: string;
  code: string;
  title: string;
  program: { id: string; name: string } | null;
  /** YYYY-MM-DD (Cairo), or null. */
  dueDate: string | null;
  status: ItEmployeeTaskStatus;
  assignees: ItEmployeeTaskCardAssigneeDto[];
  createdBy: ItEmployeeTaskPersonRefDto;
  commentCount: number;
  /** Images on the post and the comments, not counting removed ones. */
  imageCount: number;
  lastActivityAt: string;
  abilities: ItEmployeeTaskAbilitiesDto;
}

export interface ItEmployeeTaskBoardDto {
  cards: ItEmployeeTaskCardDto[];
  /** Per status, under the same rule and filters as the cards — right even when they are truncated. */
  counts: Record<ItEmployeeTaskStatus, number>;
  truncated: boolean;
}

export interface ItEmployeeTaskAssigneeDto extends ItEmployeeTaskCardAssigneeDto {
  /** The employee code (the login's username), so two people of one name can be told apart. */
  code: string | null;
  note: string | null;
  stepAt: string | null;
  /** False once the login is no longer active — «الحساب موقوف». */
  loginActive: boolean;
}

export interface ItEmployeeTaskImageDto {
  fileId: string;
  /** Null for an image on the post. */
  commentId: string | null;
  fileName: string;
  mime: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
  /** Removed by its poster or a manager: its place reads «أُزيلت الصورة». */
  removed: boolean;
}

export interface ItEmployeeTaskClosingDto {
  by: string;
  name: LocalizedString;
  at: string;
  note: string | null;
}

export interface ItEmployeeTaskDto extends Omit<ItEmployeeTaskCardDto, 'assignees' | 'program'> {
  version: number;
  description: string | null;
  program: { id: string; name: string; publisher: string | null } | null;
  creatorScope: ItEmployeeTaskCreatorScope;
  assignees: ItEmployeeTaskAssigneeDto[];
  images: ItEmployeeTaskImageDto[];
  confirmed: ItEmployeeTaskClosingDto | null;
  cancelled: ItEmployeeTaskClosingDto | null;
  createdAt: string;
}

/** One row of the thread: a comment, or a one-line record of what happened. */
export interface ItEmployeeTaskThreadEntryDto {
  id: string;
  type: ItEmployeeTaskEventType;
  at: string;
  actor: ItEmployeeTaskPersonRefDto | null;
  /** The assignee a step, an addition or a removal is about. */
  assignee: ItEmployeeTaskPersonRefDto | null;
  fromStep: ItEmployeeTaskStep | null;
  toStep: ItEmployeeTaskStep | null;
  /** A comment's text. */
  body: string | null;
  /** A step's, a return's, a confirmation's or a cancellation's note. */
  note: string | null;
  /** The image an `imageRemoved` row is about. */
  fileId: string | null;
}

/** Someone the assign key may give a task to, from the picker: an active employee login. */
export interface ItEmployeeTaskPersonDto extends ItEmployeeTaskPersonRefDto {
  /** The employee code (the login's username), so two people of one name can be told apart. */
  code: string | null;
}

/**
 * The picker's answer (`GET /people`, design §13.1): one page of the IT staff inside the assign
 * key's reach. `configured` is false while no department is chosen in «فنيو الدعم الفني»
 * (`it.technicianDepartmentIds`); nobody is IT staff then, and `items` is empty. The dialog says
 * which: «nobody is configured» is fixed in the help-desk settings, «nobody matches» is not.
 */
export interface ItEmployeeTaskPeoplePageDto {
  configured: boolean;
  items: ItEmployeeTaskPersonDto[];
  meta: PageMeta;
}

// ── Notifications and events ────────────────────────────────────────────────────────────────

/** The four notification templates (design §7.5); seeded by IT. */
export const ItEmployeeTaskTemplates = {
  Assigned: 'it.employeeTask.assigned',
  AwaitingConfirmation: 'it.employeeTask.awaitingConfirmation',
  Returned: 'it.employeeTask.returned',
  Commented: 'it.employeeTask.commented',
} as const;

/** One name per fact, as tickets do: a status change rides `statusChanged` with `from` and `to`. */
export const ItEmployeeTaskEvents = {
  Created: 'it.employeeTask.created',
  StatusChanged: 'it.employeeTask.statusChanged',
} as const;
export type ItEmployeeTaskEventName =
  (typeof ItEmployeeTaskEvents)[keyof typeof ItEmployeeTaskEvents];

/** `it.employeeTask.created` — a task given to its first assignees. */
export const ItEmployeeTaskCreatedPayloadV1 = z.object({
  taskId: objectId(),
  code: z.string(),
  assigneeUserIds: z.array(objectId()),
});
export type ItEmployeeTaskCreatedPayload = z.infer<typeof ItEmployeeTaskCreatedPayloadV1>;

/**
 * `it.employeeTask.statusChanged` — the task's status moved: a derived change (a step that moved
 * it), a return, a confirmation or a cancellation. A step that changes no status emits nothing.
 */
export const ItEmployeeTaskStatusChangedPayloadV1 = z.object({
  taskId: objectId(),
  code: z.string(),
  from: z.enum(IT_EMPLOYEE_TASK_STATUSES),
  to: z.enum(IT_EMPLOYEE_TASK_STATUSES),
});
export type ItEmployeeTaskStatusChangedPayload = z.infer<
  typeof ItEmployeeTaskStatusChangedPayloadV1
>;
